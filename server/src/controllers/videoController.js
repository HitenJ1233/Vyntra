import mongoose from 'mongoose';
import Video from '../models/Video.js';
import Comment from '../models/Comment.js';
import Like from '../models/Like.js';
import UploadSession from '../models/UploadSession.js';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { AppError } from '../middleware/errors.js';
import { enqueueTranscode } from '../services/transcoder.js';
import {
  isR2Configured,
  deleteR2Prefix,
  deleteR2Object,
  uploadBufferToR2
} from '../services/r2.js';
import {
  buildThumbnailUrl,
  extractHlsRelativePath,
  getMediaCacheControl,
  refreshSignedMediaIfNeeded
} from '../services/mediaDelivery.js';

const THUMBNAIL_EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp'
};

function parseTagsInput(tags) {
  if (Array.isArray(tags)) {
    return tags.map(t => String(t).trim()).filter(Boolean).slice(0, 15);
  }
  return String(tags || '').split(',').map(t => t.trim()).filter(Boolean).slice(0, 15);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadsDir = path.resolve(__dirname, '../../uploads');

const populateOwner = { path: 'owner', select: 'name avatarUrl' };

export async function listVideos(req, res, next) {
  try {
    const { q, category, sort = 'latest', page = 1, limit = 12 } = req.query;
    const filter = { status: 'ready' };
    if (category && category !== 'All') filter.category = category;
    if (q?.trim()) {
      const escaped = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { title: { $regex: escaped, $options: 'i' } },
        { description: { $regex: escaped, $options: 'i' } },
        { tags: { $regex: escaped, $options: 'i' } }
      ];
    }
    const sortBy = sort === 'popular' ? { viewCount: -1, publishedAt: -1 } : { publishedAt: -1 };
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(48, Math.max(1, Number(limit) || 12));
    const [videos, total] = await Promise.all([
      Video.find(filter).populate(populateOwner).sort(sortBy).skip((safePage - 1) * safeLimit).limit(safeLimit),
      Video.countDocuments(filter)
    ]);
    res.json({ videos, page: safePage, pages: Math.ceil(total / safeLimit), total });
  } catch (e) { next(e); }
}

export async function getVideoStatus(req, res, next) {
  try {
    const video = await Video.findById(req.params.id).select('status processingError title thumbnailUrl videoUrl updatedAt');
    if (!video) return res.status(404).json({ message: 'Video not found.' });
    res.json({ status: video.status, video, error: video.processingError || '' });
  } catch (e) { next(e); }
}

export async function getVideo(req, res, next) {
  try {
    const video = await Video.findById(req.params.id).populate(populateOwner);
    if (!video) return res.status(404).json({ message: 'Video not found.' });
    res.json({ video });
  } catch (e) { next(e); }
}

export async function uploadVideo(req, res, next) {
  try {
    const { title, description = '', category = 'Other', tags = '' } = req.body;
    if (!req.file) return res.status(400).json({ message: 'Choose a video file to upload.' });
    if (!title?.trim()) return res.status(400).json({ message: 'A video title is required.' });
    const video = await Video.create({
      owner: req.user._id, title: title.trim(), description, category,
      tags: String(tags).split(',').map(t => t.trim()).filter(Boolean).slice(0, 15),
      videoUrl: `/uploads/${req.file.filename}`, originalFileUrl: `/uploads/${req.file.filename}`, originalName: req.file.originalname,
      mimeType: req.file.mimetype, sizeBytes: req.file.size, status: 'processing'
    });
    await video.populate(populateOwner);
    res.status(202).json({ message: 'Upload received. Transcoding has started.', video });

    // Process after responding so large uploads do not keep the request open.
    enqueueTranscode({ videoId: video._id, originalPath: req.file.path, uploadsDir })
      .then(({ hlsUrl, thumbnailUrl }) => Video.findByIdAndUpdate(video._id, {
        videoUrl: hlsUrl, thumbnailUrl, status: 'ready', processingError: ''
      }))
      .catch(async error => {
        console.error(`Transcoding failed for video ${video._id}:`, error.message);
        await Video.findByIdAndUpdate(video._id, { status: 'failed', processingError: error.message.slice(0, 500) });
      });
  } catch (e) { next(e); }
}

export async function toggleLike(req, res, next) {
  try {
    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ message: 'Video not found.' });
    const index = video.likes.findIndex(id => id.equals(req.user._id));
    if (index >= 0) video.likes.splice(index, 1); else video.likes.push(req.user._id);
    await video.save();
    res.json({ liked: index < 0, likeCount: video.likes.length });
  } catch (e) { next(e); }
}

export async function addView(req, res, next) {
  try {
    const video = await Video.findByIdAndUpdate(req.params.id, { $inc: { viewCount: 1 } }, { new: true }).select('viewCount');
    if (!video) return res.status(404).json({ message: 'Video not found.' });
    res.json({ viewCount: video.viewCount });
  } catch (e) { next(e); }
}

export async function listComments(req, res, next) {
  try {
    const comments = await Comment.find({ video: req.params.id }).populate('user', 'name avatarUrl').sort({ createdAt: -1 }).limit(100);
    res.json({ comments });
  } catch (e) { next(e); }
}

export async function addComment(req, res, next) {
  try {
    const body = req.body.body?.trim();
    if (!body) return res.status(400).json({ message: 'Comment cannot be empty.' });
    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ message: 'Video not found.' });
    const comment = await Comment.create({ video: video._id, user: req.user._id, body, parent: req.body.parent || null });
    await comment.populate('user', 'name avatarUrl');
    res.status(201).json({ comment });
  } catch (e) { next(e); }
}

export async function myVideos(req, res, next) {
  try {
    const docs = await Video.find({ owner: req.user._id }).sort({ createdAt: -1 });
    const videos = docs.map(doc => refreshSignedMediaIfNeeded(doc.toObject()));
    res.json({ videos });
  } catch (e) { next(e); }
}

/**
 * PATCH /api/videos/:id
 * Updates metadata (title, description, category, tags) for an existing video owned by the user.
 */
export async function updateVideoDetails(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid video identifier.');
    }

    const video = await Video.findById(req.params.id);
    if (!video) {
      throw new AppError(404, 'NOT_FOUND', 'Video not found.');
    }
    if (String(video.owner) !== String(req.user._id)) {
      throw new AppError(403, 'FORBIDDEN', 'You can only edit your own videos.');
    }

    const { title, description, category, tags } = req.body;
    if (title !== undefined) video.title = title;
    if (description !== undefined) video.description = description;
    if (category !== undefined) video.category = category;
    if (tags !== undefined) video.tags = parseTagsInput(tags);

    await video.save();
    res.json({ video: refreshSignedMediaIfNeeded(video.toObject()) });
  } catch (e) {
    next(e);
  }
}

/**
 * POST /api/videos/:id/thumbnail
 * Uploads or replaces a custom thumbnail image (or captured video frame) for a creator's video.
 */
export async function updateVideoThumbnail(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid video identifier.');
    }

    const video = await Video.findById(req.params.id);
    if (!video) {
      throw new AppError(404, 'NOT_FOUND', 'Video not found.');
    }
    if (String(video.owner) !== String(req.user._id)) {
      throw new AppError(403, 'FORBIDDEN', 'You can only update thumbnails for your own videos.');
    }
    if (!req.file?.buffer?.length) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Choose a JPG, PNG, or WebP thumbnail image.');
    }

    const ext = THUMBNAIL_EXT_BY_MIME[req.file.mimetype];
    if (!ext) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Only JPG, PNG, and WebP thumbnail images are supported.');
    }

    const previousKey =
      video.thumbnailKey || extractHlsRelativePath(video.thumbnailUrl, video._id);
    const nextKey = `thumbnail-${Date.now()}${ext}`;
    const objectKey = `hls/${video._id}/${nextKey}`;

    if (isR2Configured()) {
      await uploadBufferToR2({
        key: objectKey,
        buffer: req.file.buffer,
        contentType: req.file.mimetype,
        cacheControl: getMediaCacheControl(nextKey)
      });
    } else {
      const videoHlsDir = path.join(uploadsDir, 'hls', String(video._id));
      await fs.mkdir(videoHlsDir, { recursive: true });
      await fs.writeFile(path.join(videoHlsDir, nextKey), req.file.buffer);
    }

    if (previousKey && previousKey !== nextKey && !previousKey.includes('..') && !previousKey.includes('/')) {
      if (isR2Configured()) {
        await deleteR2Object({ key: `hls/${video._id}/${previousKey}` }).catch(() => {});
      } else {
        const prevPath = path.resolve(uploadsDir, 'hls', String(video._id), previousKey);
        const videoHlsDir = path.resolve(uploadsDir, 'hls', String(video._id));
        if (prevPath.startsWith(`${videoHlsDir}${path.sep}`)) {
          await fs.rm(prevPath, { force: true }).catch(() => {});
        }
      }
    }

    const thumbnailUrl = buildThumbnailUrl({ videoId: video._id, thumbnailKey: nextKey });
    video.thumbnailKey = nextKey;
    video.thumbnailUrl = thumbnailUrl;
    await video.save();

    res.json({
      thumbnailUrl,
      video: {
        _id: video._id,
        thumbnailKey: video.thumbnailKey,
        thumbnailUrl: video.thumbnailUrl
      }
    });
  } catch (e) {
    next(e);
  }
}

export async function deleteVideo(req, res, next) {
  try {
    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ message: 'Video not found.' });
    if (String(video.owner) !== String(req.user._id)) return res.status(403).json({ message: 'You can only delete your own videos.' });

    // Remove the original and generated HLS assets from object storage (B2/R2) or local storage.
    if (isR2Configured()) {
      await Promise.all([
        deleteR2Prefix({ prefix: `raw/${video._id}/` }).catch(() => {}),
        deleteR2Prefix({ prefix: `hls/${video._id}/` }).catch(() => {})
      ]);
    }
    const localPathFromUrl = value => value?.startsWith('/uploads/') ? path.resolve(uploadsDir, value.slice('/uploads/'.length)) : null;
    const original = localPathFromUrl(video.originalFileUrl || video.videoUrl);
    if (original && original.startsWith(`${uploadsDir}${path.sep}`) && !original.includes(`${path.sep}hls${path.sep}`)) await fs.rm(original, { force: true }).catch(() => {});
    await fs.rm(path.join(uploadsDir, 'hls', String(video._id)), { recursive: true, force: true }).catch(() => {});
    await Promise.all([
      Comment.deleteMany({ video: video._id }),
      Like.deleteMany({ video: video._id }),
      UploadSession.deleteMany({ video: video._id })
    ]);
    await video.deleteOne();
    res.json({ message: 'Video deleted.' });
  } catch (e) { next(e); }
}

export async function subscriptionVideos(req, res, next) {
  try {
    const ids = req.user.subscribedTo || [];
    if (!ids.length) return res.json({ videos: [] });
    const videos = await Video.find({ owner: { $in: ids }, status: 'ready' })
      .populate(populateOwner)
      .sort({ publishedAt: -1 })
      .limit(48);
    res.json({ videos });
  } catch (e) { next(e); }
}
