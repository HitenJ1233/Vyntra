import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { protect } from '../middleware/auth.js';
import { listVideos, getVideo, uploadVideo, toggleLike, addView, listComments, addComment, myVideos, subscriptionVideos, deleteVideo } from '../controllers/videoController.js';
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
router.get('/', listVideos);
router.get('/mine', protect, myVideos);
router.get('/subscriptions', protect, subscriptionVideos);
router.post('/upload', protect, upload.single('video'), uploadVideo);
router.get('/:id/status', getVideoStatus);
router.post('/:id/retry', protect, retryVideoTranscode);
router.get('/:id/comments', listComments);
router.post('/:id/comments', protect, addComment);
router.post('/:id/like', protect, toggleLike);
router.post('/:id/view', addView);
router.delete('/:id', protect, deleteVideo);
router.get('/:id', getVideo);
export default router;
