import { Router } from 'express';
import { streamSignedHlsMedia } from '../controllers/uploadController.js';

const router = Router();

router.get('/hls/:videoId/*', streamSignedHlsMedia);

export default router;
