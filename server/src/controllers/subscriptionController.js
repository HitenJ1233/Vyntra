import Subscription from '../models/Subscription.js';
import { AppError } from '../middleware/errors.js';
import {
  resolveChannel,
  serializeChannel,
  subscribeUserToChannel,
  unsubscribeUserFromChannel
} from '../services/channelService.js';

export async function listSubscriptions(req, res, next) {
  try {
    const docs = await Subscription.find({ subscriber: req.user._id })
      .populate('channel')
      .sort({ createdAt: -1 });

    const validDocs = docs.filter(doc => doc.channel);
    const subscriptions = validDocs.map(doc => ({
      id: String(doc._id),
      notificationPreference: doc.notificationPreference,
      createdAt: doc.createdAt,
      channel: serializeChannel(doc.channel)
    }));

    const channels = validDocs.map(doc => ({
      _id: doc.channel.owner,
      channelId: doc.channel._id,
      name: doc.channel.name,
      handle: doc.channel.handle,
      avatarUrl: doc.channel.avatarUrl,
      subscriberCount: doc.channel.subscriberCount
    }));

    res.json({ subscriptions, channels });
  } catch (e) {
    next(e);
  }
}

export async function subscribe(req, res, next) {
  try {
    const channel = await resolveChannel(req.params.channelId);
    if (!channel) {
      throw new AppError(404, 'NOT_FOUND', 'Channel not found.');
    }

    const result = await subscribeUserToChannel({
      subscriberUser: req.user,
      channel,
      notificationPreference: req.body?.notificationPreference || 'all'
    });

    res.status(result.created ? 201 : 200).json({
      subscribed: result.subscribed,
      notificationPreference: result.notificationPreference,
      subscriberCount: result.subscriberCount,
      subscribedTo: result.subscribedTo
    });
  } catch (e) {
    next(e);
  }
}

export async function unsubscribe(req, res, next) {
  try {
    const channel = await resolveChannel(req.params.channelId);
    if (!channel) {
      throw new AppError(404, 'NOT_FOUND', 'Channel not found.');
    }

    const result = await unsubscribeUserFromChannel({
      subscriberUser: req.user,
      channel
    });

    res.json(result);
  } catch (e) {
    next(e);
  }
}

export async function updateNotificationPreference(req, res, next) {
  try {
    const channel = await resolveChannel(req.params.channelId);
    if (!channel) {
      throw new AppError(404, 'NOT_FOUND', 'Channel not found.');
    }

    const subscription = await Subscription.findOneAndUpdate(
      { subscriber: req.user._id, channel: channel._id },
      { notificationPreference: req.body.notificationPreference },
      { new: true }
    );

    if (!subscription) {
      throw new AppError(404, 'NOT_FOUND', 'Subscribe to this channel before updating notification preferences.');
    }

    res.json({
      subscribed: true,
      notificationPreference: subscription.notificationPreference,
      subscriberCount: Math.max(0, channel.subscriberCount || 0)
    });
  } catch (e) {
    next(e);
  }
}
