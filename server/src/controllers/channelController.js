import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import User from '../models/User.js';
import Subscription from '../models/Subscription.js';
import { AppError } from '../middleware/errors.js';
import { resolveChannel, serializeChannel } from '../services/channelService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const avatarsDir = path.resolve(__dirname, '../../uploads/avatars');

export async function getChannel(req, res, next) {
  try {
    const channel = await resolveChannel(req.params.channelId);
    if (!channel) {
      throw new AppError(404, 'NOT_FOUND', 'Channel not found.');
    }

    let viewerSubscription = { subscribed: false, notificationPreference: null };
    if (req.user) {
      const sub = await Subscription.findOne({
        subscriber: req.user._id,
        channel: channel._id
      });
      if (sub) {
        viewerSubscription = {
          subscribed: true,
          notificationPreference: sub.notificationPreference
        };
      }
    }

    res.json({
      channel: serializeChannel(channel),
      viewerSubscription
    });
  } catch (e) {
    next(e);
  }
}

export async function updateChannel(req, res, next) {
  try {
    const channel = await resolveChannel(req.params.channelId);
    if (!channel) {
      throw new AppError(404, 'NOT_FOUND', 'Channel not found.');
    }
    if (String(channel.owner) !== String(req.user._id)) {
      throw new AppError(403, 'FORBIDDEN', 'Only the channel owner can edit this channel.');
    }

    const { name, handle, description, avatarUrl, avatarMeta, bannerUrl, links } = req.body;
    const userUpdates = {};

    if (name !== undefined) {
      channel.name = name;
      userUpdates.name = name;
    }
    if (handle !== undefined) channel.handle = handle.toLowerCase();
    if (description !== undefined) channel.description = description;
    if (bannerUrl !== undefined) channel.bannerUrl = bannerUrl;
    if (links !== undefined) channel.links = links;

    if (avatarUrl !== undefined || avatarMeta !== undefined) {
      const nextUrl = avatarUrl !== undefined ? avatarUrl : channel.avatarUrl;
      channel.avatarUrl = nextUrl;
      if (avatarUrl !== undefined) userUpdates.avatarUrl = nextUrl;
      channel.avatarMeta = {
        url: nextUrl,
        key: avatarMeta?.key ?? channel.avatarMeta?.key ?? '',
        mimeType: avatarMeta?.mimeType ?? channel.avatarMeta?.mimeType ?? '',
        sizeBytes: avatarMeta?.sizeBytes ?? channel.avatarMeta?.sizeBytes ?? 0,
        updatedAt: new Date()
      };
    }

    await channel.save();
    if (Object.keys(userUpdates).length > 0) {
      await User.findByIdAndUpdate(req.user._id, userUpdates);
    }

    res.json({ channel: serializeChannel(channel) });
  } catch (e) {
    next(e);
  }
}

export async function uploadChannelAvatar(req, res, next) {
  try {
    const channel = await resolveChannel(req.params.channelId);
    if (!channel) {
      if (req.file?.path) await fs.rm(req.file.path, { force: true }).catch(() => {});
      throw new AppError(404, 'NOT_FOUND', 'Channel not found.');
    }
    if (String(channel.owner) !== String(req.user._id)) {
      if (req.file?.path) await fs.rm(req.file.path, { force: true }).catch(() => {});
      throw new AppError(403, 'FORBIDDEN', 'Only the channel owner can update the channel avatar.');
    }
    if (!req.file) {
      throw new AppError(400, 'BAD_REQUEST', 'Choose an image file to upload.');
    }

    const previousAvatar = channel.avatarUrl;
    const avatarUrl = `/uploads/avatars/${req.file.filename}`;

    channel.avatarUrl = avatarUrl;
    channel.avatarMeta = {
      url: avatarUrl,
      key: `avatars/${req.file.filename}`,
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      updatedAt: new Date()
    };
    await channel.save();
    await User.findByIdAndUpdate(req.user._id, { avatarUrl });

    if (previousAvatar?.startsWith('/uploads/avatars/')) {
      const oldName = path.basename(previousAvatar);
      const oldPath = path.join(avatarsDir, oldName);
      if (oldPath !== req.file.path) {
        await fs.rm(oldPath, { force: true }).catch(() => {});
      }
    }

    res.json({
      avatarUrl,
      channel: serializeChannel(channel)
    });
  } catch (e) {
    next(e);
  }
}
