import { Router } from 'express';
import { optionalProtect } from '../middleware/auth.js';
import {
  listCatalogVideos,
  listChannelVideos,
  getRelatedVideos,
  getCatalogVideo
} from '../controllers/catalogController.js';

export const catalogRoutes = Router();
catalogRoutes.get('/', listCatalogVideos);
catalogRoutes.get('/:videoId/related', getRelatedVideos);

export const catalogDetailRoutes = Router();
catalogDetailRoutes.get('/:id', optionalProtect, getCatalogVideo);

export const channelVideoRoutes = Router();
channelVideoRoutes.get('/:channelId/videos', listChannelVideos);

export default catalogRoutes;
