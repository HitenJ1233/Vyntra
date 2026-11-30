import { Router } from 'express';
import { z } from 'zod';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  likeVideo,
  unlikeVideo,
  listNestedComments,
  createComment
} from '../controllers/engagementController.js';

const commentBodySchema = z.object({
  body: z.string().trim().min(1, 'Comment cannot be empty.').max(1000, 'Comment cannot exceed 1000 characters.'),
  parent: z.string().trim().nullable().optional()
});

const router = Router();
router.post('/:videoId/like', protect, likeVideo);
router.delete('/:videoId/like', protect, unlikeVideo);
router.get('/:videoId/comments', listNestedComments);
router.post('/:videoId/comments', protect, validate({ body: commentBodySchema }), createComment);

export default router;
