import { Router } from 'express';
import { z } from 'zod';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  listSubscriptions,
  subscribe,
  unsubscribe,
  updateNotificationPreference
} from '../controllers/subscriptionController.js';

const prefEnum = z.enum(['all', 'personalized', 'none']);

const subscribeSchema = z
  .object({
    notificationPreference: prefEnum.optional()
  })
  .optional()
  .default({});

const notificationSchema = z.object({
  notificationPreference: prefEnum
});

const router = Router();
router.get('/', protect, listSubscriptions);
router.post('/:channelId', protect, validate({ body: subscribeSchema }), subscribe);
router.delete('/:channelId', protect, unsubscribe);
router.patch('/:channelId/notifications', protect, validate({ body: notificationSchema }), updateNotificationPreference);

export default router;
