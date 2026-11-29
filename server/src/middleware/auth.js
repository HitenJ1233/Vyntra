import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { env } from '../config/env.js';

function unauthorized(res, message) {
  return res.status(401).json({
    message,
    error: { code: 'UNAUTHORIZED', message, details: [] },
    timestamp: new Date().toISOString()
  });
}

export async function protect(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return unauthorized(res, 'Sign in to continue.');
    const payload = jwt.verify(token, env.JWT_SECRET);
    const user = await User.findById(payload.id);
    if (!user) return unauthorized(res, 'Account not found.');
    req.user = user;
    next();
  } catch {
    return unauthorized(res, 'Session expired or token is invalid.');
  }
}

export async function optionalProtect(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return next();
    const payload = jwt.verify(token, env.JWT_SECRET);
    const user = await User.findById(payload.id);
    if (user) req.user = user;
  } catch {
    // Anonymous fallback when optional token is expired/invalid.
  }
  return next();
}
