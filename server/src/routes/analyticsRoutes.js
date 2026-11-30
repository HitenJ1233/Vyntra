import { Router } from 'express';
import { z } from 'zod';
import { optionalProtect, protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  trackVideoView,
  ingestWatchEvent,
  getStudioAnalytics
} from '../controllers/analyticsController.js';

const watchEventSchema = z.object({
  videoId: z.string().trim().min(1, 'videoId is required.'),
  watchedSeconds: z.number().min(0).max(3600),
  positionSec: z.number().min(0).max(864000).optional().default(0),
  durationSec: z.number().min(0).max(864000).optional().default(0),
  sessionId: z.string().trim().max(120).optional().default('')
});

const router = Router();
router.post('/videos/:videoId/view', optionalProtect, trackVideoView);
router.post('/watch-events', optionalProtect, validate({ body: watchEventSchema }), ingestWatchEvent);
router.get('/studio/analytics', protect, getStudioAnalytics);

export default router;
