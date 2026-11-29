import { Router } from 'express';
import { z } from 'zod';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { getMe, updateMe } from '../controllers/userController.js';

const updateMeSchema = z
  .object({
    name: z.string().trim().min(1, 'Name cannot be empty.').max(60, 'Name must be at most 60 characters.').optional(),
    avatarUrl: z.string().trim().max(500, 'Avatar URL is too long.').optional(),
    avatarMeta: z
      .object({
        url: z.string().trim().max(500).optional(),
        key: z.string().trim().max(300).optional(),
        mimeType: z.string().trim().max(120).optional(),
        sizeBytes: z.number().int().nonnegative().optional()
      })
      .optional()
  })
  .refine(data => data.name !== undefined || data.avatarUrl !== undefined, {
    message: 'Provide at least one field to update.'
  });

const router = Router();
router.get('/me', protect, getMe);
router.patch('/me', protect, validate({ body: updateMeSchema }), updateMe);

export default router;
