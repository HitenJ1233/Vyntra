import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import UploadSession from '../models/UploadSession.js';
import Video from '../models/Video.js';
import { AppError } from '../middleware/errors.js';
import {
  isR2Configured,
  createMultipartUpload,
  signUploadPart,
  completeMultipartUpload,
  abortMultipartUpload,
  getR2Object,
  deleteR2Prefix
} from '../services/r2.js';
import { enqueueTranscodeJob } from '../services/transcodeQueue.js';
import {
  verifyPlaybackKey,
  rewriteM3u8WithSignatures,
  getMediaCacheControl,
  getMediaContentType,
  refreshSignedMediaIfNeeded
} from '../services/mediaDelivery.js';
import { logger } from '../utils/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const localUploadsDir = path.resolve(__dirname, '../../uploads');

export const PART_SIZE_BYTES = 10 * 1024 * 1024; // 10 MiB (R2 requires >= 5 MiB for non-final parts)
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function sanitizeExtension(fileName = '') {
  const ext = path.extname(fileName).toLowerCase();
  if (/^\.[a-z0-9]{1,8}$/.test(ext)) return ext;
  return '.mp4';
}

function parseTags(tags) {
  if (Array.isArray(tags)) {
    return tags.map(t => String(t).trim()).filter(Boolean).slice(0, 15);
  }
  return String(tags || '').split(',').map(t => t.trim()).filter(Boolean).slice(0, 15);
}

/**
 * POST /api/uploads/init
 */
export async function initUpload(req, res, next) {
  try {
    const { fileName, contentType, sizeBytes, title, description = '', category = 'Other', tags = '' } = req.body;
    const ext = sanitizeExtension(fileName);
    const totalParts = Math.max(1, Math.ceil(sizeBytes / PART_SIZE_BYTES));

    const video = await Video.create({
      owner: req.user._id,
      title: title.trim(),
      description,
      category,
      tags: parseTags(tags),
      originalName: fileName,
      mimeType: contentType,
      sizeBytes,
      status: 'queued',
      processingStage: 'queued',
      processingProgress: 0
    });

    const storageKey = `raw/${video._id}/source${ext}`;
    video.storageKey = storageKey;
    await video.save();

    const uploadId = `upl_${crypto.randomBytes(12).toString('hex')}`;
    const useR2 = isR2Configured();
    let r2UploadId = `local_${uploadId}`;

    if (useR2) {
      const created = await createMultipartUpload({ key: storageKey, contentType });
      r2UploadId = created.uploadId;
    } else {
      const partDir = path.join(localUploadsDir, 'parts', uploadId);
      await fs.mkdir(partDir, { recursive: true });
    }

    await UploadSession.create({
      uploadId,
      owner: req.user._id,
      video: video._id,
      r2UploadId,
      storageKey,
      mode: useR2 ? 'r2' : 'local',
      fileName,
      contentType,
      sizeBytes,
      partSizeBytes: PART_SIZE_BYTES,
      totalParts,
      status: 'initiated',
      expiresAt: new Date(Date.now() + SESSION_TTL_MS)
    });

    logger.info('Multipart upload initiated', {
      uploadId,
      videoId: String(video._id),
      mode: useR2 ? 'r2' : 'local',
      totalParts
    });

    res.status(201).json({
      uploadId,
      videoId: String(video._id),
      storageKey,
      partSizeBytes: PART_SIZE_BYTES,
      totalParts,
      mode: useR2 ? 'r2' : 'local'
    });
  } catch (err) {
    next(err);
  }
}

async function loadOwnedSession(uploadId, userId) {
  const session = await UploadSession.findOne({ uploadId });
  if (!session) {
    throw new AppError(404, 'NOT_FOUND', 'Upload session not found.');
  }
  if (!session.owner.equals(userId)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this upload session.');
  }
  if (session.status === 'aborted' || session.status === 'expired') {
    throw new AppError(409, 'UPLOAD_INACTIVE', `Upload session is ${session.status}.`);
  }
  return session;
}

/**
 * POST /api/uploads/:uploadId/parts/sign
 */
export async function signParts(req, res, next) {
  try {
    const session = await loadOwnedSession(req.params.uploadId, req.user._id);
    if (session.status === 'completed') {
      throw new AppError(409, 'UPLOAD_COMPLETED', 'Upload session is already completed.');
    }

    const { partNumbers } = req.body;
    const uniqueParts = [...new Set(partNumbers)].sort((a, b) => a - b);
    for (const partNumber of uniqueParts) {
      if (partNumber < 1 || partNumber > session.totalParts) {
        throw new AppError(400, 'INVALID_PART_NUMBER', `Part number ${partNumber} is out of range (1-${session.totalParts}).`);
      }
    }

    const parts = await Promise.all(
      uniqueParts.map(async partNumber => {
        if (session.mode === 'r2') {
          const url = await signUploadPart({
            key: session.storageKey,
            uploadId: session.r2UploadId,
            partNumber
          });
          return { partNumber, url };
        }
        return {
          partNumber,
          url: `/api/uploads/${session.uploadId}/parts/${partNumber}`
        };
      })
    );

    if (session.status === 'initiated') {
      session.status = 'uploading';
      await session.save();
    }

    res.json({ parts });
  } catch (err) {
    next(err);
  }
}

/**
 * PUT /api/uploads/:uploadId/parts/:partNumber
 * Local dev fallback endpoint when R2 is not configured.
 */
export async function uploadLocalPart(req, res, next) {
  try {
    const session = await loadOwnedSession(req.params.uploadId, req.user._id);
    if (session.mode !== 'local') {
      throw new AppError(400, 'BAD_REQUEST', 'Direct part upload is only used in local fallback mode.');
    }

    const partNumber = Number(req.params.partNumber);
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > session.totalParts) {
      throw new AppError(400, 'INVALID_PART_NUMBER', 'Invalid part number.');
    }

    const partDir = path.join(localUploadsDir, 'parts', session.uploadId);
    await fs.mkdir(partDir, { recursive: true });
    const partPath = path.join(partDir, `part_${partNumber}`);

    const hash = crypto.createHash('md5');
    req.on('data', chunk => hash.update(chunk));
    await pipeline(req, createWriteStream(partPath));
    const etag = `"${hash.digest('hex')}"`;

    res.setHeader('ETag', etag);
    res.status(200).json({ partNumber, etag });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/uploads/:uploadId/complete
 */
export async function completeUpload(req, res, next) {
  try {
    const session = await loadOwnedSession(req.params.uploadId, req.user._id);
    if (session.status === 'completed') {
      const video = await Video.findById(session.video);
      return res.status(202).json({
        message: 'Upload already completed. Transcoding queued.',
        video,
        jobId: `transcode_${session.video}`
      });
    }

    const { parts } = req.body;
    const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber);
    if (sorted.length !== session.totalParts) {
      throw new AppError(400, 'INCOMPLETE_PARTS', `Expected ${session.totalParts} parts, received ${sorted.length}.`);
    }

    for (let i = 0; i < sorted.length; i += 1) {
      if (sorted[i].partNumber !== i + 1) {
        throw new AppError(400, 'INVALID_PART_ORDER', `Missing or out-of-order part ${i + 1}.`);
      }
    }

    if (session.mode === 'r2') {
      await completeMultipartUpload({
        key: session.storageKey,
        uploadId: session.r2UploadId,
        parts: sorted
      });
    } else {
      const targetPath = path.resolve(localUploadsDir, session.storageKey);
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      const outStream = createWriteStream(targetPath);
      const partDir = path.join(localUploadsDir, 'parts', session.uploadId);

      await new Promise((resolve, reject) => {
        outStream.on('error', reject);
        outStream.on('finish', resolve);
        (async () => {
          for (const p of sorted) {
            const partPath = path.join(partDir, `part_${p.partNumber}`);
            const data = await fs.readFile(partPath);
            outStream.write(data);
          }
          outStream.end();
        })().catch(reject);
      });

      await fs.rm(partDir, { recursive: true, force: true }).catch(() => {});
    }

    session.parts = sorted;
    session.status = 'completed';
    await session.save();

    const video = await Video.findByIdAndUpdate(
      session.video,
      { status: 'queued', processingStage: 'queued', processingProgress: 0, processingError: '' },
      { new: true }
    );

    const { jobId } = await enqueueTranscodeJob({
      videoId: String(video._id),
      storageKey: session.storageKey
    });

    res.status(202).json({
      message: 'Upload completed. Transcoding queued.',
      video,
      jobId
    });
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /api/uploads/:uploadId
 */
export async function abortUpload(req, res, next) {
  try {
    const session = await loadOwnedSession(req.params.uploadId, req.user._id);
    if (session.status === 'completed') {
      throw new AppError(409, 'UPLOAD_COMPLETED', 'Cannot abort a completed upload.');
    }

    if (session.mode === 'r2') {
      await abortMultipartUpload({
        key: session.storageKey,
        uploadId: session.r2UploadId
      }).catch(err => {
        logger.warn('R2 abortMultipartUpload warning', { uploadId: session.uploadId, error: err.message });
      });
      await deleteR2Prefix({ prefix: `hls/${session.video}/` }).catch(() => {});
    } else {
      const partDir = path.join(localUploadsDir, 'parts', session.uploadId);
      await fs.rm(partDir, { recursive: true, force: true }).catch(() => {});
      await fs.rm(path.join(localUploadsDir, 'hls', String(session.video)), { recursive: true, force: true }).catch(() => {});
    }

    session.status = 'aborted';
    await session.save();
    await Video.findByIdAndDelete(session.video).catch(() => {});

    res.json({ message: 'Upload aborted.', uploadId: session.uploadId });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/videos/:videoId/status
 */
export async function getVideoStatus(req, res, next) {
  try {
    const videoId = req.params.videoId || req.params.id;
    const video = await Video.findById(videoId).select(
      'status processingStage processingProgress processingError title thumbnailUrl thumbnailKey videoUrl hlsMasterUrl durationSec renditions updatedAt'
    );
    if (!video) {
      throw new AppError(404, 'NOT_FOUND', 'Video not found.');
    }

    const refreshed = refreshSignedMediaIfNeeded(video.toObject());

    res.json({
      videoId: String(refreshed._id),
      status: refreshed.status,
      stage: refreshed.processingStage || refreshed.status,
      progress: refreshed.processingProgress ?? (refreshed.status === 'ready' ? 100 : 0),
      error: refreshed.processingError || '',
      video: {
        _id: refreshed._id,
        title: refreshed.title,
        videoUrl: refreshed.hlsMasterUrl || refreshed.videoUrl,
        thumbnailUrl: refreshed.thumbnailUrl,
        thumbnailKey: refreshed.thumbnailKey || '',
        durationSec: refreshed.durationSec || 0,
        renditions: refreshed.renditions || []
      }
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/videos/:videoId/retry
 */
export async function retryVideoTranscode(req, res, next) {
  try {
    const videoId = req.params.videoId || req.params.id;
    const video = await Video.findById(videoId);
    if (!video) {
      throw new AppError(404, 'NOT_FOUND', 'Video not found.');
    }
    if (!video.owner.equals(req.user._id)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to retry this video.');
    }
    if (video.status !== 'failed') {
      throw new AppError(409, 'INVALID_STATE', 'Only failed transcode jobs can be retried.');
    }
    if (!video.storageKey) {
      throw new AppError(400, 'MISSING_SOURCE', 'Source storage key is missing for this video.');
    }

    video.status = 'queued';
    video.processingStage = 'queued';
    video.processingProgress = 0;
    video.processingError = '';
    await video.save();

    const { jobId } = await enqueueTranscodeJob({
      videoId: String(video._id),
      storageKey: video.storageKey
    });

    res.status(202).json({
      message: 'Transcode job re-queued.',
      status: 'queued',
      jobId
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/media/hls/:videoId/*
 * Signed playback proxy for private Cloudflare R2 HLS playlists, .ts segments, and thumbnails.
 */
export async function streamSignedHlsMedia(req, res, next) {
  try {
    const { videoId } = req.params;
    const relativePath = req.params[0] || '';
    if (!relativePath || relativePath.includes('..')) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid media path.');
    }

    const key = `hls/${videoId}/${relativePath}`;
    const { exp, sig } = req.query;
    if (!verifyPlaybackKey(key, exp, sig)) {
      throw new AppError(403, 'INVALID_SIGNATURE', 'Playback signature is missing, invalid, or expired.');
    }

    res.setHeader('Content-Type', getMediaContentType(relativePath));
    res.setHeader('Cache-Control', getMediaCacheControl(relativePath));
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (isR2Configured()) {
      const obj = await getR2Object({ key });
      if (relativePath.endsWith('.m3u8')) {
        const text = await obj.Body.transformToString();
        const subDir = path.posix.dirname(relativePath) === '.' ? '' : path.posix.dirname(relativePath);
        const rewritten = rewriteM3u8WithSignatures({ content: text, videoId, subDir });
        return res.send(rewritten);
      }
      await pipeline(obj.Body, res);
      return;
    }

    const localFile = path.resolve(localUploadsDir, 'hls', videoId, relativePath);
    if (relativePath.endsWith('.m3u8')) {
      const text = await fs.readFile(localFile, 'utf8');
      const subDir = path.posix.dirname(relativePath) === '.' ? '' : path.posix.dirname(relativePath);
      const rewritten = rewriteM3u8WithSignatures({ content: text, videoId, subDir });
      return res.send(rewritten);
    }
    return res.sendFile(localFile);
  } catch (err) {
    if (err.code === 'ERR_STREAM_PREMATURE_CLOSE' || err.code === 'ECONNRESET' || err.name === 'AbortError' || res.headersSent) {
      return;
    }
    if (err.name === 'NoSuchKey' || err.code === 'ENOENT') {
      return next(new AppError(404, 'NOT_FOUND', 'Media asset not found.'));
    }
    next(err);
  }
}
