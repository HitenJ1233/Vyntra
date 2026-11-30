import mongoose from 'mongoose';
import Video from '../models/Video.js';
import Like from '../models/Like.js';
import Comment from '../models/Comment.js';
import { AppError } from '../middleware/errors.js';

async function countVideoLikes(video) {
  const [likeDocs, freshVideo] = await Promise.all([
    Like.countDocuments({ video: video._id }),
    Video.findById(video._id).select('likes').lean()
  ]);
  return Math.max(likeDocs, freshVideo?.likes?.length || 0);
}

export async function likeVideo(req, res, next) {
  try {
    const { videoId } = req.params;
    if (!mongoose.isValidObjectId(videoId)) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid video identifier.');
    }

    const video = await Video.findById(videoId).select('_id likes');
    if (!video) {
      throw new AppError(404, 'NOT_FOUND', 'Video not found.');
    }

    try {
      await Like.create({ user: req.user._id, video: video._id });
    } catch (err) {
      if (err.code !== 11000) throw err;
    }

    await Video.updateOne({ _id: video._id }, { $addToSet: { likes: req.user._id } });
    const likeCount = await countVideoLikes(video);
    res.json({ liked: true, likeCount });
  } catch (e) {
    next(e);
  }
}

export async function unlikeVideo(req, res, next) {
  try {
    const { videoId } = req.params;
    if (!mongoose.isValidObjectId(videoId)) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid video identifier.');
    }

    const video = await Video.findById(videoId).select('_id likes');
    if (!video) {
      throw new AppError(404, 'NOT_FOUND', 'Video not found.');
    }

    await Promise.all([
      Like.deleteOne({ user: req.user._id, video: video._id }),
      Video.updateOne({ _id: video._id }, { $pull: { likes: req.user._id } })
    ]);

    const likeCount = await countVideoLikes(video);
    res.json({ liked: false, likeCount });
  } catch (e) {
    next(e);
  }
}

export async function listNestedComments(req, res, next) {
  try {
    const { videoId } = req.params;
    if (!mongoose.isValidObjectId(videoId)) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid video identifier.');
    }

    const docs = await Comment.find({ video: videoId })
      .populate('user', 'name avatarUrl')
      .sort({ createdAt: 1 })
      .limit(300)
      .lean();

    const byId = new Map();
    const roots = [];

    for (const doc of docs) {
      byId.set(String(doc._id), { ...doc, replies: [] });
    }

    for (const doc of docs) {
      const node = byId.get(String(doc._id));
      if (doc.parent && byId.has(String(doc.parent))) {
        byId.get(String(doc.parent)).replies.push(node);
      } else {
        roots.push(node);
      }
    }

    // Top-level comments newest first; nested replies chronological
    roots.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    res.json({ comments: roots, totalCount: docs.length });
  } catch (e) {
    next(e);
  }
}

export async function createComment(req, res, next) {
  try {
    const { videoId } = req.params;
    if (!mongoose.isValidObjectId(videoId)) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid video identifier.');
    }

    const body = req.body.body?.trim();
    if (!body) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Comment cannot be empty.');
    }

    const video = await Video.findById(videoId).select('_id');
    if (!video) {
      throw new AppError(404, 'NOT_FOUND', 'Video not found.');
    }

    let parentId = null;
    if (req.body.parent) {
      if (!mongoose.isValidObjectId(req.body.parent)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid parent comment identifier.');
      }
      const parentComment = await Comment.findById(req.body.parent).select('_id video');
      if (!parentComment) {
        throw new AppError(404, 'NOT_FOUND', 'Parent comment not found.');
      }
      if (String(parentComment.video) !== String(video._id)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Parent comment belongs to a different video.');
      }
      parentId = parentComment._id;
    }

    const comment = await Comment.create({
      video: video._id,
      user: req.user._id,
      body,
      parent: parentId
    });
    await comment.populate('user', 'name avatarUrl');

    const serialized = { ...comment.toObject(), replies: [] };
    res.status(201).json({ comment: serialized });
  } catch (e) {
    next(e);
  }
}
