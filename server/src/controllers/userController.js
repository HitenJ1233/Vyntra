import User from '../models/User.js';
import { ensureChannelForUser, serializeChannel } from '../services/channelService.js';

export function serializeUser(user, channel = null) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    avatarUrl: user.avatarUrl || '',
    channelId: channel ? String(channel._id) : undefined,
    handle: channel ? channel.handle : undefined,
    subscribedTo: (user.subscribedTo || []).map(id => String(id))
  };
}

export async function getMe(req, res, next) {
  try {
    const channel = await ensureChannelForUser(req.user);
    res.json({
      user: serializeUser(req.user, channel),
      channel: serializeChannel(channel)
    });
  } catch (e) {
    next(e);
  }
}

export async function updateMe(req, res, next) {
  try {
    const { name, avatarUrl, avatarMeta } = req.body;
    const channel = await ensureChannelForUser(req.user);

    if (name !== undefined) {
      req.user.name = name;
      channel.name = name;
    }
    if (avatarUrl !== undefined) {
      req.user.avatarUrl = avatarUrl;
      channel.avatarUrl = avatarUrl;
      channel.avatarMeta = {
        url: avatarUrl,
        key: avatarMeta?.key || channel.avatarMeta?.key || '',
        mimeType: avatarMeta?.mimeType || channel.avatarMeta?.mimeType || '',
        sizeBytes: avatarMeta?.sizeBytes ?? channel.avatarMeta?.sizeBytes ?? 0,
        updatedAt: new Date()
      };
    }

    await Promise.all([req.user.save(), channel.save()]);
    const refreshedUser = await User.findById(req.user._id);

    res.json({
      user: serializeUser(refreshedUser, channel),
      channel: serializeChannel(channel)
    });
  } catch (e) {
    next(e);
  }
}
