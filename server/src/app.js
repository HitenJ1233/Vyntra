import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { isRedisReady } from './config/redis.js';
import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import channelRoutes from './routes/channelRoutes.js';
import subscriptionRoutes from './routes/subscriptionRoutes.js';
import videoRoutes from './routes/videoRoutes.js';
import uploadRoutes from './routes/uploadRoutes.js';
import mediaRoutes from './routes/mediaRoutes.js';
import { notFound, errorHandler } from './middleware/errors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();
  app.use(cors({ origin: env.CLIENT_URL || 'http://localhost:5173' }));
  app.use(express.json({ limit: '1mb' }));
  if (process.env.NODE_ENV !== 'test' && env.NODE_ENV !== 'test') {
    app.use(morgan('dev'));
  }
  app.use(
    '/api',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: process.env.NODE_ENV === 'test' || env.NODE_ENV === 'test' ? 5000 : 300,
      standardHeaders: 'draft-7',
      legacyHeaders: false
    })
  );
  app.use(
    '/uploads',
    express.static(path.resolve(__dirname, '../uploads'), {
      maxAge: '1h',
      setHeaders(res) {
        res.setHeader('X-Content-Type-Options', 'nosniff');
      }
    })
  );

  app.get('/api/health', (req, res) =>
    res.json({
      status: 'ok',
      service: 'Vyntra API',
      redis: isRedisReady() ? 'connected' : 'disabled_or_unavailable',
      timestamp: new Date().toISOString()
    })
  );

  // Member A: Auth, Users, Channels & Subscriptions
  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/channels', channelRoutes);
  app.use('/api/subscriptions', subscriptionRoutes);

  // Member B: R2 Multipart Uploads & Signed Media Delivery
  app.use('/api/uploads', uploadRoutes);
  app.use('/api/media', mediaRoutes);

  // Member B & C shared baseline video routes (future uploads/catalog/library/analytics mount here)
  app.use('/api/videos', videoRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
