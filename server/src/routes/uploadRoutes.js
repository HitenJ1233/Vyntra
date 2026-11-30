import { Router } from 'express';
import { z } from 'zod';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  initUpload,
  signParts,
  uploadLocalPart,
  completeUpload,
  abortUpload
} from '../controllers/uploadController.js';

const router = Router();

const initSchema = {
  body: z.object({
    fileName: z.string().trim().min(1).max(255),
    contentType: z.string().trim().refine(v => v.startsWith('video/'), {
      message: 'Only video content types are accepted.'
    }),
    sizeBytes: z.coerce.number().int().min(1).max(2 * 1024 * 1024 * 1024),
    title: z.string().trim().min(1, 'A video title is required.').max(120),
    description: z.string().max(3000).optional().default(''),
    category: z.string().trim().max(60).optional().default('Other'),
    tags: z.union([z.string(), z.array(z.string())]).optional().default('')
  })
};

const signPartsSchema = {
  body: z.object({
    partNumbers: z.array(z.coerce.number().int().min(1)).min(1).max(100)
  })
};

const completeSchema = {
  body: z.object({
    parts: z.array(
      z.object({
        partNumber: z.coerce.number().int().min(1),
        etag: z.string().trim().min(1)
      })
    ).min(1)
  })
};

router.post('/init', protect, validate(initSchema), initUpload);
router.post('/:uploadId/parts/sign', protect, validate(signPartsSchema), signParts);
router.put('/:uploadId/parts/:partNumber', protect, uploadLocalPart);
router.post('/:uploadId/complete', protect, validate(completeSchema), completeUpload);
router.delete('/:uploadId', protect, abortUpload);

export default router;
