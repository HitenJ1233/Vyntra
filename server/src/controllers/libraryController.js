import mongoose from 'mongoose';
import Playlist from '../models/Playlist.js';
import WatchHistory from '../models/WatchHistory.js';
import Video from '../models/Video.js';
import { AppError } from '../middleware/errors.js';
import { enrichVideosForResponse } from './catalogController.js';

async function ensureWatchLaterPlaylist(userId) {
  let watchLater = await Playlist.findOne({ owner: userId, systemType: 'watch_later' });
  if (watchLater) return watchLater;

  try {
    watchLater = await Playlist.create({
      owner: userId,
      title: 'Watch Later',
      description: 'Videos saved to watch later.',
      isSystem: true,
      systemType: 'watch_later',
      visibility: 'private',
      items: []
    });
    return watchLater;
  } catch (err) {
    if (err.code === 11000) {
      return Playlist.findOne({ owner: userId, systemType: 'watch_later' });
    }
    throw err;
  }
}

async function resolveTargetPlaylist(playlistId, userId) {
  if (playlistId === 'watch-later') {
    return ensureWatchLaterPlaylist(userId);
  }
  if (!mongoose.isValidObjectId(playlistId)) {
    throw new AppError(400, 'BAD_REQUEST', 'Invalid playlist identifier.');
  }
  const playlist = await Playlist.findById(playlistId);
  if (!playlist) {
    throw new AppError(404, 'NOT_FOUND', 'Playlist not found.');
  }
  return playlist;
}

async function serializePlaylistsWithPreviews(playlists) {
  const previewVideoIds = [
    ...new Set(
      playlists
        .map(p => p.items?.[0]?.video)
        .filter(Boolean)
        .map(id => String(id))
    )
  ];

  const previewDocs = previewVideoIds.length
    ? await Video.find({ _id: { $in: previewVideoIds } }).select('thumbnailUrl thumbnailKey videoUrl hlsMasterUrl')
    : [];
  const enrichedPreviews = await enrichVideosForResponse(previewDocs);
  const thumbMap = new Map(enrichedPreviews.map(v => [String(v._id), v.thumbnailUrl || '']));

  return playlists.map(p => {
    const obj = typeof p.toObject === 'function' ? p.toObject() : p;
    const firstVideoId = obj.items?.[0]?.video ? String(obj.items[0].video) : null;
    return {
      ...obj,
      videoCount: obj.items?.length || 0,
      videoIds: (obj.items || []).map(item => String(item.video)),
      coverThumbnailUrl: firstVideoId ? thumbMap.get(firstVideoId) || '' : ''
    };
  });
}

export async function listPlaylists(req, res, next) {
  try {
    await ensureWatchLaterPlaylist(req.user._id);
    const docs = await Playlist.find({ owner: req.user._id }).sort({
      isSystem: -1,
      updatedAt: -1
    });
    const playlists = await serializePlaylistsWithPreviews(docs);
    res.json({ playlists });
  } catch (e) {
    next(e);
  }
}

export async function createPlaylist(req, res, next) {
  try {
    const title = req.body.title?.trim();
    if (!title) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Playlist title is required.');
    }

    const playlist = await Playlist.create({
      owner: req.user._id,
      title,
      description: req.body.description?.trim() || '',
      visibility: req.body.visibility === 'public' ? 'public' : 'private',
      isSystem: false,
      systemType: null,
      items: []
    });

    const [serialized] = await serializePlaylistsWithPreviews([playlist]);
    res.status(201).json({ playlist: serialized });
  } catch (e) {
    next(e);
  }
}

export async function getPlaylist(req, res, next) {
  try {
    const playlist = await resolveTargetPlaylist(req.params.playlistId, req.user._id);
    if (String(playlist.owner) !== String(req.user._id) && playlist.visibility !== 'public') {
      throw new AppError(403, 'FORBIDDEN', 'This playlist is private.');
    }

    const orderedIds = (playlist.items || []).map(item => String(item.video));
    const rawVideos = orderedIds.length
      ? await Video.find({ _id: { $in: orderedIds } }).populate('owner', 'name avatarUrl')
      : [];
    const enriched = await enrichVideosForResponse(rawVideos);
    const videoById = new Map(enriched.map(v => [String(v._id), v]));

    const items = (playlist.items || [])
      .map(item => {
        const video = videoById.get(String(item.video));
        if (!video) return null;
        return { addedAt: item.addedAt, video };
      })
      .filter(Boolean);

    res.json({
      playlist: {
        ...playlist.toObject(),
        videoCount: items.length,
        videoIds: items.map(i => String(i.video._id)),
        items
      }
    });
  } catch (e) {
    next(e);
  }
}

export async function updatePlaylist(req, res, next) {
  try {
    const playlist = await resolveTargetPlaylist(req.params.playlistId, req.user._id);
    if (String(playlist.owner) !== String(req.user._id)) {
      throw new AppError(403, 'FORBIDDEN', 'Only the playlist owner can edit this playlist.');
    }

    if (req.body.title !== undefined) {
      if (playlist.isSystem) {
        throw new AppError(400, 'BAD_REQUEST', 'System playlists cannot be renamed.');
      }
      playlist.title = req.body.title.trim();
    }
    if (req.body.description !== undefined) {
      playlist.description = req.body.description.trim();
    }
    if (req.body.visibility !== undefined && !playlist.isSystem) {
      playlist.visibility = req.body.visibility;
    }

    await playlist.save();
    const [serialized] = await serializePlaylistsWithPreviews([playlist]);
    res.json({ playlist: serialized });
  } catch (e) {
    next(e);
  }
}

export async function deletePlaylist(req, res, next) {
  try {
    const playlist = await resolveTargetPlaylist(req.params.playlistId, req.user._id);
    if (String(playlist.owner) !== String(req.user._id)) {
      throw new AppError(403, 'FORBIDDEN', 'Only the playlist owner can delete this playlist.');
    }
    if (playlist.isSystem) {
      throw new AppError(400, 'BAD_REQUEST', 'The Watch Later playlist cannot be deleted.');
    }

    await playlist.deleteOne();
    res.json({ deleted: true, id: String(playlist._id) });
  } catch (e) {
    next(e);
  }
}

export async function addVideoToPlaylist(req, res, next) {
  try {
    const { playlistId, videoId } = req.params;
    if (!mongoose.isValidObjectId(videoId)) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid video identifier.');
    }

    const [playlist, video] = await Promise.all([
      resolveTargetPlaylist(playlistId, req.user._id),
      Video.findById(videoId).select('_id')
    ]);

    if (!video) {
      throw new AppError(404, 'NOT_FOUND', 'Video not found.');
    }
    if (String(playlist.owner) !== String(req.user._id)) {
      throw new AppError(403, 'FORBIDDEN', 'Only the playlist owner can add videos.');
    }

    const alreadyExists = playlist.items.some(item => String(item.video) === String(video._id));
    if (!alreadyExists) {
      playlist.items.unshift({ video: video._id, addedAt: new Date() });
      await playlist.save();
    }

    const [serialized] = await serializePlaylistsWithPreviews([playlist]);
    res.status(alreadyExists ? 200 : 201).json({
      added: !alreadyExists,
      playlist: serialized
    });
  } catch (e) {
    next(e);
  }
}

export async function removeVideoFromPlaylist(req, res, next) {
  try {
    const { playlistId, videoId } = req.params;
    if (!mongoose.isValidObjectId(videoId)) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid video identifier.');
    }

    const playlist = await resolveTargetPlaylist(playlistId, req.user._id);
    if (String(playlist.owner) !== String(req.user._id)) {
      throw new AppError(403, 'FORBIDDEN', 'Only the playlist owner can remove videos.');
    }

    const beforeCount = playlist.items.length;
    playlist.items = playlist.items.filter(item => String(item.video) !== String(videoId));
    if (playlist.items.length !== beforeCount) {
      await playlist.save();
    }

    const [serialized] = await serializePlaylistsWithPreviews([playlist]);
    res.json({
      removed: playlist.items.length !== beforeCount,
      playlist: serialized
    });
  } catch (e) {
    next(e);
  }
}

export async function listWatchHistory(req, res, next) {
  try {
    const safeLimit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
    const entries = await WatchHistory.find({ user: req.user._id })
      .sort({ watchedAt: -1 })
      .limit(safeLimit)
      .lean();

    const videoIds = entries.map(e => e.video);
    const rawVideos = videoIds.length
      ? await Video.find({ _id: { $in: videoIds } }).populate('owner', 'name avatarUrl')
      : [];
    const enriched = await enrichVideosForResponse(rawVideos);
    const videoById = new Map(enriched.map(v => [String(v._id), v]));

    const history = entries
      .map(entry => {
        const video = videoById.get(String(entry.video));
        if (!video) return null;
        return {
          _id: String(entry._id),
          lastPositionSec: entry.lastPositionSec || 0,
          durationSec: entry.durationSec || video.durationSec || 0,
          watchedAt: entry.watchedAt,
          video
        };
      })
      .filter(Boolean);

    res.json({ history });
  } catch (e) {
    next(e);
  }
}

export async function getWatchHistoryEntry(req, res, next) {
  try {
    const { videoId } = req.params;
    if (!mongoose.isValidObjectId(videoId)) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid video identifier.');
    }
    const entry = await WatchHistory.findOne({ user: req.user._id, video: videoId }).lean();
    res.json({
      entry: entry
        ? {
            lastPositionSec: entry.lastPositionSec || 0,
            durationSec: entry.durationSec || 0,
            watchedAt: entry.watchedAt
          }
        : null
    });
  } catch (e) {
    next(e);
  }
}

export async function upsertWatchHistory(req, res, next) {
  try {
    const { videoId } = req.params;
    if (!mongoose.isValidObjectId(videoId)) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid video identifier.');
    }

    const video = await Video.findById(videoId).select('_id durationSec');
    if (!video) {
      throw new AppError(404, 'NOT_FOUND', 'Video not found.');
    }

    const lastPositionSec = Math.max(0, Number(req.body.lastPositionSec) || 0);
    const durationSec = Math.max(0, Number(req.body.durationSec) || video.durationSec || 0);

    const entry = await WatchHistory.findOneAndUpdate(
      { user: req.user._id, video: video._id },
      {
        $set: {
          lastPositionSec,
          durationSec,
          watchedAt: new Date()
        }
      },
      { upsert: true, new: true }
    );

    res.json({
      entry: {
        _id: String(entry._id),
        videoId: String(video._id),
        lastPositionSec: entry.lastPositionSec,
        durationSec: entry.durationSec,
        watchedAt: entry.watchedAt
      }
    });
  } catch (e) {
    next(e);
  }
}

export async function removeWatchHistoryItem(req, res, next) {
  try {
    const { videoId } = req.params;
    if (!mongoose.isValidObjectId(videoId)) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid video identifier.');
    }
    await WatchHistory.deleteOne({ user: req.user._id, video: videoId });
    res.json({ removed: true, videoId });
  } catch (e) {
    next(e);
  }
}

export async function clearWatchHistory(req, res, next) {
  try {
    const result = await WatchHistory.deleteMany({ user: req.user._id });
    res.json({ cleared: true, deletedCount: result.deletedCount || 0 });
  } catch (e) {
    next(e);
  }
}
