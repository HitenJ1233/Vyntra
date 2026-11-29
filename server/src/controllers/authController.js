import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import User from '../models/User.js';
import Subscription from '../models/Subscription.js';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errors.js';
import {
  ensureChannelForUser,
  resolveChannel,
  subscribeUserToChannel,
  unsubscribeUserFromChannel
} from '../services/channelService.js';
import { serializeUser } from './userController.js';

const googleClient = new OAuth2Client();

function tokenFor(user) {
  return jwt.sign({ id: user._id }, env.JWT_SECRET, { expiresIn: '7d' });
}

export async function googleLogin(req, res, next) {
  try {
    const { credential } = req.body;
    if (typeof credential !== 'string' || !credential.trim()) {
      throw new AppError(400, 'VALIDATION_ERROR', 'A Google credential is required.');
    }
    if (!env.GOOGLE_CLIENT_ID) {
      throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Google sign-in is not configured.');
    }

    let payload;
    try {
      const ticket = await googleClient.verifyIdToken({
        idToken: credential,
        audience: env.GOOGLE_CLIENT_ID
      });
      payload = ticket.getPayload();
    } catch {
      throw new AppError(401, 'UNAUTHORIZED', 'Could not verify your Google account. Please try again.');
    }

    if (!payload?.sub || !payload.email || payload.email_verified !== true) {
      throw new AppError(401, 'UNAUTHORIZED', 'Google must provide a verified email address.');
    }

    const email = payload.email.toLowerCase().trim();
    let user = await User.findOne({ googleId: payload.sub });
    if (!user) {
      user = await User.findOne({ email }).select('+passwordHash');
      if (user?.googleId && user.googleId !== payload.sub) {
        throw new AppError(409, 'CONFLICT', 'This email is already linked to another Google account.');
      }
      if (!user) {
        user = new User({
          name: (payload.name || email.split('@')[0]).trim().slice(0, 60),
          email,
          googleId: payload.sub,
          avatarUrl: payload.picture || ''
        });
      } else {
        user.googleId = payload.sub;
        if (!user.avatarUrl && payload.picture) user.avatarUrl = payload.picture;
      }
    }

    await user.save();
    const channel = await ensureChannelForUser(user);
    res.json({ token: tokenFor(user), user: serializeUser(user, channel) });
  } catch (e) {
    next(e);
  }
}

export async function register(req, res, next) {
  try {
    const { name, email, password } = req.body;
    if (!name?.trim() || !email?.trim() || !password) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Name, email and password are required.');
    }
    if (password.length < 8) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Password must contain at least 8 characters.');
    }
    const exists = await User.findOne({ email: email.toLowerCase().trim() });
    if (exists) {
      throw new AppError(409, 'CONFLICT', 'An account with this email already exists.');
    }
    const user = await User.create({
      name: name.trim(),
      email,
      passwordHash: await bcrypt.hash(password, 12)
    });
    const channel = await ensureChannelForUser(user);
    res.status(201).json({ token: tokenFor(user), user: serializeUser(user, channel) });
  } catch (e) {
    next(e);
  }
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: email?.toLowerCase().trim() }).select('+passwordHash');
    if (!user || !user.passwordHash || !(await bcrypt.compare(password || '', user.passwordHash))) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password.');
    }
    const channel = await ensureChannelForUser(user);
    res.json({ token: tokenFor(user), user: serializeUser(user, channel) });
  } catch (e) {
    next(e);
  }
}

export async function me(req, res, next) {
  try {
    const channel = await ensureChannelForUser(req.user);
    res.json({ user: serializeUser(req.user, channel) });
  } catch (e) {
    next(e);
  }
}

export async function toggleSubscribe(req, res, next) {
  try {
    const channel = await resolveChannel(req.params.channelId);
    if (!channel) {
      throw new AppError(404, 'NOT_FOUND', 'Channel not found.');
    }
    const existing = await Subscription.findOne({
      subscriber: req.user._id,
      channel: channel._id
    });

    const result = existing
      ? await unsubscribeUserFromChannel({ subscriberUser: req.user, channel })
      : await subscribeUserToChannel({ subscriberUser: req.user, channel });

    res.json({
      subscribed: result.subscribed,
      subscriberCount: result.subscriberCount,
      subscribedTo: result.subscribedTo
    });
  } catch (e) {
    next(e);
  }
}

export async function getSubscriptions(req, res, next) {
  try {
    const docs = await Subscription.find({ subscriber: req.user._id }).populate('channel');
    if (docs.length > 0) {
      const channels = docs
        .filter(doc => doc.channel)
        .map(doc => ({
          _id: doc.channel.owner,
          channelId: doc.channel._id,
          name: doc.channel.name,
          handle: doc.channel.handle,
          avatarUrl: doc.channel.avatarUrl
        }));
      return res.json({ channels });
    }

    const user = await User.findById(req.user._id).populate('subscribedTo', 'name avatarUrl');
    return res.json({ channels: user?.subscribedTo || [] });
  } catch (e) {
    next(e);
  }
}
