import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';

const JWT_SECRET = process.env.JWT_SECRET || 'vyntra_default_dev_secret_jwt_key_2026';

function tokenFor(user) {
  return jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: '7d' });
}
function publicUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    avatarUrl: user.avatarUrl,
    subscribedTo: (user.subscribedTo || []).map(id => String(id))
  };
}

export async function register(req, res, next) {
  try {
    const { name, email, password } = req.body;
    if (!name?.trim() || !email?.trim() || !password) return res.status(400).json({ message: 'Name, email and password are required.' });
    if (password.length < 8) return res.status(400).json({ message: 'Password must contain at least 8 characters.' });
    const exists = await User.findOne({ email: email.toLowerCase().trim() });
    if (exists) return res.status(409).json({ message: 'An account with this email already exists.' });
    const user = await User.create({ name: name.trim(), email, passwordHash: await bcrypt.hash(password, 12) });
    res.status(201).json({ token: tokenFor(user), user: publicUser(user) });
  } catch (e) { next(e); }
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: email?.toLowerCase().trim() }).select('+passwordHash');
    if (!user || !await bcrypt.compare(password || '', user.passwordHash)) return res.status(401).json({ message: 'Invalid email or password.' });
    res.json({ token: tokenFor(user), user: publicUser(user) });
  } catch (e) { next(e); }
}

export function me(req, res) { res.json({ user: publicUser(req.user) }); }

export async function toggleSubscribe(req, res, next) {
  try {
    const { channelId } = req.params;
    if (String(channelId) === String(req.user._id)) {
      return res.status(400).json({ message: 'You cannot subscribe to your own channel.' });
    }
    const channel = await User.findById(channelId).select('_id name');
    if (!channel) return res.status(404).json({ message: 'Channel not found.' });
    const list = req.user.subscribedTo || [];
    const index = list.findIndex(id => String(id) === String(channelId));
    if (index >= 0) list.splice(index, 1); else list.push(channel._id);
    req.user.subscribedTo = list;
    await req.user.save();
    res.json({ subscribed: index < 0, subscribedTo: list.map(id => String(id)) });
  } catch (e) { next(e); }
}

export async function getSubscriptions(req, res, next) {
  try {
    const user = await User.findById(req.user._id).populate('subscribedTo', 'name avatarUrl');
    res.json({ channels: user?.subscribedTo || [] });
  } catch (e) { next(e); }
}
