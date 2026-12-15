import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { z } from 'zod';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { AppError } from '../middleware/errors.js';
import { listVideos, getVideo, uploadVideo, toggleLike, addView, listComments, addComment, myVideos, subscriptionVideos, deleteVideo, updateVideoDetails, updateVideoThumbnail } from '../controllers/videoController.js';
import { getVideoStatus, retryVideoTranscode } from '../controllers/uploadController.js';

const router = Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = path.resolve(__dirname, '../../uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${path.extname(file.originalname).toLowerCase()}`)
});
const upload = multer({ storage, limits: { fileSize: 500 * 1024 * 1024 }, fileFilter: (req, file, cb) => {
  if (file.mimetype.startsWith('video/')) cb(null, true); else cb(new Error('Only video files are accepted.'));
} });
const uploadThumbnail = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new AppError(400, 'VALIDATION_ERROR', 'Only JPG, PNG, and WebP thumbnail images are supported.'));
    }
  }
});
const updateVideoSchema = {
  body: z.object({
    title: z.string().trim().min(1, 'A video title is required.').max(120).optional(),
    description: z.string().max(3000).optional(),
    category: z.string().trim().min(1, 'Category cannot be empty.').max(60).optional(),
    tags: z.union([z.string(), z.array(z.string())]).optional()
  }).refine(
    data => data.title !== undefined || data.description !== undefined || data.category !== undefined || data.tags !== undefined,
    { message: 'Provide at least one video detail field to update.' }
  )
};

router.get('/', listVideos);
router.get('/mine', protect, myVideos);
router.get('/subscriptions', protect, subscriptionVideos);
router.post('/upload', protect, upload.single('video'), uploadVideo);
router.patch('/:id', protect, validate(updateVideoSchema), updateVideoDetails);
router.post('/:id/thumbnail', protect, uploadThumbnail.single('thumbnail'), updateVideoThumbnail);
router.get('/:id/status', getVideoStatus);
router.post('/:id/retry', protect, retryVideoTranscode);
router.get('/:id/comments', listComments);
router.post('/:id/comments', protect, addComment);
router.post('/:id/like', protect, toggleLike);
router.post('/:id/view', addView);
router.delete('/:id', protect, deleteVideo);
router.get('/:id', getVideo);
export default router;
