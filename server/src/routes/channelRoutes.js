import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { z } from 'zod';
import { optionalProtect, protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { AppError } from '../middleware/errors.js';
import { getChannel, updateChannel, uploadChannelAvatar } from '../controllers/channelController.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const avatarsDir = path.resolve(__dirname, '../../uploads/avatars');
if (!fs.existsSync(avatarsDir)) {
  fs.mkdirSync(avatarsDir, { recursive: true });
}

const avatarStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, avatarsDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '.png').toLowerCase() || '.png';
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  }
});

const uploadAvatar = multer({
  storage: avatarStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new AppError(400, 'VALIDATION_ERROR', 'Only image files are accepted for channel avatars.'));
  }
});

const linkSchema = z.object({
  label: z.string().trim().min(1, 'Link label is required.').max(40),
  url: z
    .string()
    .trim()
    .url('Link must be a valid http(s) URL.')
    .refine(v => /^https?:\/\//i.test(v), 'Link must start with http:// or https://')
});

const updateChannelSchema = z.object({
  name: z.string().trim().min(1, 'Channel name cannot be empty.').max(80).optional(),
  handle: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9_-]{1,38}[a-z0-9]$/, 'Handle must be 3-40 lowercase letters, numbers, hyphens, or underscores.')
    .optional(),
  description: z.string().trim().max(2000).optional(),
  avatarUrl: z.string().trim().max(500).optional(),
  avatarMeta: z
    .object({
      url: z.string().trim().max(500).optional(),
      key: z.string().trim().max(300).optional(),
      mimeType: z.string().trim().max(120).optional(),
      sizeBytes: z.number().int().nonnegative().optional()
    })
    .optional(),
  bannerUrl: z.string().trim().max(500).optional(),
  links: z.array(linkSchema).max(5, 'At most 5 links are allowed.').optional()
});

const router = Router();
router.get('/:channelId', optionalProtect, getChannel);
router.patch('/:channelId', protect, validate({ body: updateChannelSchema }), updateChannel);
router.post('/:channelId/avatar', protect, uploadAvatar.single('avatar'), uploadChannelAvatar);

export default router;
