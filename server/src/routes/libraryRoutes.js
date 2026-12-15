import { Router } from 'express';
import { z } from 'zod';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  listPlaylists,
  createPlaylist,
  getPlaylist,
  updatePlaylist,
  deletePlaylist,
  addVideoToPlaylist,
  removeVideoFromPlaylist,
  listWatchHistory,
  getWatchHistoryEntry,
  upsertWatchHistory,
  removeWatchHistoryItem,
  clearWatchHistory
} from '../controllers/libraryController.js';

const createPlaylistSchema = z.object({
  title: z.string().trim().min(1, 'Playlist title is required.').max(100),
  description: z.string().trim().max(500).optional(),
  visibility: z.enum(['private', 'public']).optional()
});

const updatePlaylistSchema = z.object({
  title: z.string().trim().min(1, 'Playlist title cannot be empty.').max(100).optional(),
  description: z.string().trim().max(500).optional(),
  visibility: z.enum(['private', 'public']).optional()
});

const upsertHistorySchema = z.object({
  lastPositionSec: z.number().min(0).max(864000),
  durationSec: z.number().min(0).max(864000).optional()
});

const router = Router();

router.get('/playlists', protect, listPlaylists);
router.post('/playlists', protect, validate({ body: createPlaylistSchema }), createPlaylist);
router.get('/playlists/:playlistId', protect, getPlaylist);
router.patch('/playlists/:playlistId', protect, validate({ body: updatePlaylistSchema }), updatePlaylist);
router.delete('/playlists/:playlistId', protect, deletePlaylist);
router.post('/playlists/:playlistId/videos/:videoId', protect, addVideoToPlaylist);
router.delete('/playlists/:playlistId/videos/:videoId', protect, removeVideoFromPlaylist);

router.get('/history', protect, listWatchHistory);
router.delete('/history', protect, clearWatchHistory);
router.get('/history/:videoId', protect, getWatchHistoryEntry);
router.put('/history/:videoId', protect, validate({ body: upsertHistorySchema }), upsertWatchHistory);
router.delete('/history/:videoId', protect, removeWatchHistoryItem);

export default router;
