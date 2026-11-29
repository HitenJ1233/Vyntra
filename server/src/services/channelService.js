import crypto from 'node:crypto';
import mongoose from 'mongoose';
import Channel from '../models/Channel.js';
import Subscription from '../models/Subscription.js';
import User from '../models/User.js';
import { AppError } from '../middleware/errors.js';

function baseHandleFromName(name = 'creator') {
  const cleaned = String(name)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return cleaned.length >= 3 ? cleaned : `creator-${cleaned || 'vyntra'}`.slice(0, 28);
}

async function allocateUniqueHandle(name) {
  const base = baseHandleFromName(name);
  const existing = await Channel.exists({ handle: base });
  if (!existing) return base;
  for (let i = 0; i < 6; i++) {
    const suffix = crypto.randomBytes(2).toString('hex');
    const candidate = `${base.slice(0, 32)}-${suffix}`;
    if (!(await Channel.exists({ handle: candidate }))) return candidate;
  }
  return `${base.slice(0, 24)}-${Date.now().toString(36)}`;
}

/**
 * Ensures every User has an associated Channel record, creating one lazily if needed.
 */
export async function ensureChannelForUser(user) {
  if (!user) return null;
  let channel = await Channel.findOne({ owner: user._id });
  if (channel) return channel;

  const handle = await allocateUniqueHandle(user.name || 'creator');
  try {
    channel = await Channel.create({
      owner: user._id,
      name: user.name || 'Creator',
      handle,
      avatarUrl: user.avatarUrl || '',
      avatarMeta: user.avatarUrl ? { url: user.avatarUrl, updatedAt: new Date() } : {}
    });
    return channel;
  } catch (err) {
    if (err.code === 11000) {
      const existing = await Channel.findOne({ owner: user._id });
      if (existing) return existing;
    }
    throw err;
  }
}

/**
 * Resolves a channel by Channel._id, owner User._id (with lazy provisioning), or @handle.
 */
export async function resolveChannel(identifier) {
  const raw = String(identifier || '').trim();
  if (!raw) return null;

  if (!raw.startsWith('@') && mongoose.isValidObjectId(raw)) {
    const byIdOrOwner = await Channel.findOne({ $or: [{ _id: raw }, { owner: raw }] });
    if (byIdOrOwner) return byIdOrOwner;

    const ownerUser = await User.findById(raw);
    if (ownerUser) return ensureChannelForUser(ownerUser);
    return null;
  }

  const normalizedHandle = raw.replace(/^@+/, '').toLowerCase();
  return Channel.findOne({ handle: normalizedHandle });
}

export function serializeChannel(channel) {
  if (!channel) return null;
  return {
    id: String(channel._id),
    ownerId: String(channel.owner),
    name: channel.name,
    handle: channel.handle,
    description: channel.description || '',
    avatarUrl: channel.avatarUrl || '',
    avatarMeta: {
      url: channel.avatarMeta?.url || channel.avatarUrl || '',
      key: channel.avatarMeta?.key || '',
      mimeType: channel.avatarMeta?.mimeType || '',
      sizeBytes: channel.avatarMeta?.sizeBytes || 0,
      updatedAt: channel.avatarMeta?.updatedAt || null
    },
    bannerUrl: channel.bannerUrl || '',
    links: (channel.links || []).map(l => ({ label: l.label, url: l.url })),
    subscriberCount: Math.max(0, Number(channel.subscriberCount || 0)),
    createdAt: channel.createdAt,
    updatedAt: channel.updatedAt
  };
}

export async function subscribeUserToChannel({ subscriberUser, channel, notificationPreference = 'all' }) {
  if (String(channel.owner) === String(subscriberUser._id)) {
    throw new AppError(400, 'BAD_REQUEST', 'You cannot subscribe to your own channel.');
  }

  let created = false;
  let subscription;
  try {
    subscription = await Subscription.create({
      subscriber: subscriberUser._id,
      channel: channel._id,
      channelOwner: channel.owner,
      notificationPreference
    });
    created = true;
  } catch (err) {
    if (err.code !== 11000) throw err;
    subscription = await Subscription.findOne({ subscriber: subscriberUser._id, channel: channel._id });
  }

  let latestChannel = channel;
  if (created) {
    latestChannel = await Channel.findByIdAndUpdate(
      channel._id,
      { $inc: { subscriberCount: 1 } },
      { new: true }
    );
  }

  const updatedUser = await User.findByIdAndUpdate(
    subscriberUser._id,
    { $addToSet: { subscribedTo: channel.owner } },
    { new: true }
  );

  return {
    created,
    subscribed: true,
    notificationPreference: subscription.notificationPreference,
    subscriberCount: Math.max(0, latestChannel?.subscriberCount || 0),
    subscribedTo: (updatedUser?.subscribedTo || []).map(id => String(id))
  };
}

export async function unsubscribeUserFromChannel({ subscriberUser, channel }) {
  const deleted = await Subscription.findOneAndDelete({
    subscriber: subscriberUser._id,
    channel: channel._id
  });

  let latestChannel = channel;
  if (deleted) {
    latestChannel = await Channel.findOneAndUpdate(
      { _id: channel._id, subscriberCount: { $gt: 0 } },
      { $inc: { subscriberCount: -1 } },
      { new: true }
    );
    if (!latestChannel) {
      latestChannel = await Channel.findById(channel._id);
    }
  }

  const updatedUser = await User.findByIdAndUpdate(
    subscriberUser._id,
    { $pull: { subscribedTo: channel.owner } },
    { new: true }
  );

  return {
    subscribed: false,
    notificationPreference: null,
    subscriberCount: Math.max(0, latestChannel?.subscriberCount || 0),
    subscribedTo: (updatedUser?.subscribedTo || []).map(id => String(id))
  };
}
