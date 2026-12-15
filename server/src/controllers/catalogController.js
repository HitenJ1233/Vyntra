import mongoose from 'mongoose';
import Video from '../models/Video.js';
import Channel from '../models/Channel.js';
import Like from '../models/Like.js';
import Subscription from '../models/Subscription.js';
import VideoMetrics from '../models/VideoMetrics.js';
import { AppError } from '../middleware/errors.js';
import { resolveChannel } from '../services/channelService.js';
import { buildPlaybackUrls } from '../services/mediaDelivery.js';
import { getPendingViewsForVideo } from '../workers/metricsFlushJob.js';

function encodeCursor(payload) {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeCursor(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function refreshSignedMediaIfNeeded(videoObj) {
  if (videoObj.hlsMasterUrl?.startsWith('/api/media/hls/') || videoObj.videoUrl?.startsWith('/api/media/hls/')) {
    const urls = buildPlaybackUrls({ videoId: videoObj._id });
    videoObj.hlsMasterUrl = urls.hlsMasterUrl;
    videoObj.videoUrl = urls.hlsMasterUrl;
    if (!videoObj.thumbnailUrl || videoObj.thumbnailUrl.startsWith('/api/media/hls/')) {
      videoObj.thumbnailUrl = urls.thumbnailUrl;
    }
  }
  return videoObj;
}

export async function enrichVideosForResponse(rawVideos) {
  if (!rawVideos?.length) return [];
  const plain = rawVideos.map(doc => {
    const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
    return refreshSignedMediaIfNeeded(obj);
  });

  const ownerIds = [
    ...new Set(
      plain
        .map(v => (v.owner?._id ? String(v.owner._id) : v.owner ? String(v.owner) : null))
        .filter(Boolean)
    )
  ];
  const videoIds = plain.map(v => v._id);

  const [channels, likeCounts] = await Promise.all([
    ownerIds.length > 0
      ? Channel.find({ owner: { $in: ownerIds } })
          .select('_id owner name handle avatarUrl subscriberCount')
          .lean()
      : [],
    Like.aggregate([
      { $match: { video: { $in: videoIds } } },
      { $group: { _id: '$video', count: { $sum: 1 } } }
    ])
  ]);

  const channelByOwner = new Map(channels.map(ch => [String(ch.owner), ch]));
  const likeCountByVideo = new Map(likeCounts.map(row => [String(row._id), row.count]));

  return plain.map(v => {
    const ownerId = v.owner?._id ? String(v.owner._id) : v.owner ? String(v.owner) : null;
    const ch = ownerId ? channelByOwner.get(ownerId) : null;
    const likeCount = Math.max(likeCountByVideo.get(String(v._id)) || 0, v.likes?.length || 0);
    const ownerObj =
      v.owner && typeof v.owner === 'object'
        ? {
            _id: ownerId,
            name: ch?.name || v.owner.name || 'Vyntra Creator',
            avatarUrl: ch?.avatarUrl || v.owner.avatarUrl || '',
            channelId: ch ? String(ch._id) : ownerId,
            handle: ch?.handle || '',
            subscriberCount: Math.max(0, ch?.subscriberCount || 0)
          }
        : {
            _id: ownerId,
            name: ch?.name || 'Vyntra Creator',
            avatarUrl: ch?.avatarUrl || '',
            channelId: ch ? String(ch._id) : ownerId,
            handle: ch?.handle || '',
            subscriberCount: Math.max(0, ch?.subscriberCount || 0)
          };

    return {
      ...v,
      owner: ownerObj,
      likeCount
    };
  });
}

function buildSearchFilter({ q, category }) {
  const filter = { status: 'ready' };
  if (category && category !== 'All') {
    filter.category = category;
  }
  if (q?.trim()) {
    const escaped = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { title: { $regex: escaped, $options: 'i' } },
      { description: { $regex: escaped, $options: 'i' } },
      { tags: { $regex: escaped, $options: 'i' } }
    ];
  }
  return filter;
}

function computeTrendingScore({ recentViews = 0, totalViews = 0, likeCount = 0, publishedAt }) {
  const publishedMs = publishedAt ? new Date(publishedAt).getTime() : Date.now();
  const ageHours = Math.max(0, (Date.now() - publishedMs) / 3600000);
  const engagementWeight = recentViews * 2.5 + totalViews * 0.25 + likeCount * 6;
  return Number((engagementWeight / Math.pow(ageHours + 2, 1.35)).toFixed(6));
}

export async function listCatalogVideos(req, res, next) {
  try {
    const { q, category, sort = 'latest', cursor, limit = 12 } = req.query;
    const safeLimit = Math.min(48, Math.max(1, Number(limit) || 12));
    const baseFilter = buildSearchFilter({ q, category });

    if (sort === 'trending') {
      const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
      const candidates = await Video.find(baseFilter)
        .populate('owner', 'name avatarUrl')
        .sort({ publishedAt: -1, _id: -1 })
        .limit(300)
        .lean();

      const candidateIds = candidates.map(v => v._id);
      const [recentMetrics, likeCounts] = await Promise.all([
        candidateIds.length
          ? VideoMetrics.aggregate([
              { $match: { video: { $in: candidateIds }, date: { $gte: sevenDaysAgo } } },
              { $group: { _id: '$video', recentViews: { $sum: '$views' } } }
            ])
          : [],
        candidateIds.length
          ? Like.aggregate([
              { $match: { video: { $in: candidateIds } } },
              { $group: { _id: '$video', count: { $sum: 1 } } }
            ])
          : []
      ]);

      const recentMap = new Map(recentMetrics.map(m => [String(m._id), m.recentViews]));
      const likeMap = new Map(likeCounts.map(l => [String(l._id), l.count]));

      const scored = candidates
        .map(v => {
          const likeCount = Math.max(likeMap.get(String(v._id)) || 0, v.likes?.length || 0);
          const recentViews = recentMap.get(String(v._id)) || 0;
          const trendingScore = computeTrendingScore({
            recentViews,
            totalViews: v.viewCount || 0,
            likeCount,
            publishedAt: v.publishedAt || v.createdAt
          });
          return { ...v, trendingScore };
        })
        .sort((a, b) => {
          if (b.trendingScore !== a.trendingScore) return b.trendingScore - a.trendingScore;
          const timeDiff =
            new Date(b.publishedAt || b.createdAt).getTime() -
            new Date(a.publishedAt || a.createdAt).getTime();
          if (timeDiff !== 0) return timeDiff;
          return String(b._id).localeCompare(String(a._id));
        });

      const decoded = decodeCursor(cursor);
      let filtered = scored;
      if (decoded && typeof decoded.score === 'number' && decoded.id) {
        filtered = scored.filter(item => {
          if (item.trendingScore < decoded.score) return true;
          if (item.trendingScore === decoded.score) {
            return String(item._id) < String(decoded.id);
          }
          return false;
        });
      }

      const slice = filtered.slice(0, safeLimit);
      const hasMore = filtered.length > safeLimit;
      const lastItem = slice[slice.length - 1];
      const nextCursor =
        hasMore && lastItem
          ? encodeCursor({ score: lastItem.trendingScore, id: String(lastItem._id) })
          : null;

      const enriched = await enrichVideosForResponse(slice);
      return res.json({
        videos: enriched,
        nextCursor,
        total: candidates.length
      });
    }

    const decoded = decodeCursor(cursor);
    const queryFilter = { ...baseFilter };
    let sortBy = { publishedAt: -1, _id: -1 };

    if (sort === 'popular') {
      sortBy = { viewCount: -1, publishedAt: -1, _id: -1 };
      if (decoded && typeof decoded.viewCount === 'number' && decoded.id && mongoose.isValidObjectId(decoded.id)) {
        const cursorDate = decoded.publishedAt ? new Date(decoded.publishedAt) : new Date(0);
        const cursorObjId = new mongoose.Types.ObjectId(decoded.id);
        queryFilter.$and = [
          {
            $or: [
              { viewCount: { $lt: decoded.viewCount } },
              { viewCount: decoded.viewCount, publishedAt: { $lt: cursorDate } },
              { viewCount: decoded.viewCount, publishedAt: cursorDate, _id: { $lt: cursorObjId } }
            ]
          }
        ];
      }
    } else if (decoded && decoded.publishedAt && decoded.id && mongoose.isValidObjectId(decoded.id)) {
      const cursorDate = new Date(decoded.publishedAt);
      const cursorObjId = new mongoose.Types.ObjectId(decoded.id);
      queryFilter.$and = [
        {
          $or: [
            { publishedAt: { $lt: cursorDate } },
            { publishedAt: cursorDate, _id: { $lt: cursorObjId } }
          ]
        }
      ];
    }

    const [rows, total] = await Promise.all([
      Video.find(queryFilter)
        .populate('owner', 'name avatarUrl')
        .sort(sortBy)
        .limit(safeLimit + 1),
      Video.countDocuments(baseFilter)
    ]);

    const hasMore = rows.length > safeLimit;
    const pageItems = hasMore ? rows.slice(0, safeLimit) : rows;
    const last = pageItems[pageItems.length - 1];

    const nextCursor =
      hasMore && last
        ? encodeCursor(
            sort === 'popular'
              ? {
                  viewCount: last.viewCount || 0,
                  publishedAt: (last.publishedAt || last.createdAt).toISOString(),
                  id: String(last._id)
                }
              : {
                  publishedAt: (last.publishedAt || last.createdAt).toISOString(),
                  id: String(last._id)
                }
          )
        : null;

    const videos = await enrichVideosForResponse(pageItems);
    return res.json({ videos, nextCursor, total });
  } catch (e) {
    next(e);
  }
}

export async function listChannelVideos(req, res, next) {
  try {
    const channel = await resolveChannel(req.params.channelId);
    if (!channel) {
      throw new AppError(404, 'NOT_FOUND', 'Channel not found.');
    }

    const safeLimit = Math.min(48, Math.max(1, Number(req.query.limit) || 12));
    const decoded = decodeCursor(req.query.cursor);
    const filter = { owner: channel.owner, status: 'ready' };

    if (decoded && decoded.publishedAt && decoded.id && mongoose.isValidObjectId(decoded.id)) {
      const cursorDate = new Date(decoded.publishedAt);
      const cursorObjId = new mongoose.Types.ObjectId(decoded.id);
      filter.$or = [
        { publishedAt: { $lt: cursorDate } },
        { publishedAt: cursorDate, _id: { $lt: cursorObjId } }
      ];
    }

    const rows = await Video.find(filter)
      .populate('owner', 'name avatarUrl')
      .sort({ publishedAt: -1, _id: -1 })
      .limit(safeLimit + 1);

    const hasMore = rows.length > safeLimit;
    const pageItems = hasMore ? rows.slice(0, safeLimit) : rows;
    const last = pageItems[pageItems.length - 1];

    const nextCursor =
      hasMore && last
        ? encodeCursor({
            publishedAt: (last.publishedAt || last.createdAt).toISOString(),
            id: String(last._id)
          })
        : null;

    const videos = await enrichVideosForResponse(pageItems);
    res.json({ videos, nextCursor });
  } catch (e) {
    next(e);
  }
}

export async function getRelatedVideos(req, res, next) {
  try {
    const { videoId } = req.params;
    if (!mongoose.isValidObjectId(videoId)) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid video identifier.');
    }

    const safeLimit = Math.min(20, Math.max(1, Number(req.query.limit) || 8));
    const target = await Video.findById(videoId).select('_id category tags owner').lean();
    if (!target) {
      throw new AppError(404, 'NOT_FOUND', 'Video not found.');
    }

    const primaryConditions = [];
    if (target.category) primaryConditions.push({ category: target.category });
    if (target.tags?.length) primaryConditions.push({ tags: { $in: target.tags } });
    if (target.owner) primaryConditions.push({ owner: target.owner });

    let related = [];
    if (primaryConditions.length > 0) {
      related = await Video.find({
        _id: { $ne: target._id },
        status: 'ready',
        $or: primaryConditions
      })
        .populate('owner', 'name avatarUrl')
        .sort({ viewCount: -1, publishedAt: -1 })
        .limit(safeLimit);
    }

    if (related.length < safeLimit) {
      const existingIds = [target._id, ...related.map(v => v._id)];
      const fallback = await Video.find({
        _id: { $nin: existingIds },
        status: 'ready'
      })
        .populate('owner', 'name avatarUrl')
        .sort({ viewCount: -1, publishedAt: -1 })
        .limit(safeLimit - related.length);
      related = [...related, ...fallback];
    }

    const videos = await enrichVideosForResponse(related);
    res.json({ videos });
  } catch (e) {
    next(e);
  }
}

export async function getCatalogVideo(req, res, next) {
  try {
    const { id } = req.params;
    if (id === 'mine' || id === 'subscriptions') {
      return next();
    }
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid video identifier.');
    }

    const video = await Video.findById(id).populate('owner', 'name avatarUrl');
    if (!video) {
      throw new AppError(404, 'NOT_FOUND', 'Video not found.');
    }

    const [enriched] = await enrichVideosForResponse([video]);
    const pendingViews = await getPendingViewsForVideo(video._id);
    enriched.viewCount = (enriched.viewCount || 0) + pendingViews;

    let liked = false;
    let viewerSubscription = { subscribed: false, notificationPreference: null };

    if (req.user) {
      const [likeDoc, subDoc] = await Promise.all([
        Like.exists({ user: req.user._id, video: video._id }),
        enriched.owner?.channelId && mongoose.isValidObjectId(enriched.owner.channelId)
          ? Subscription.findOne({
              subscriber: req.user._id,
              channel: enriched.owner.channelId
            })
          : null
      ]);

      liked = Boolean(likeDoc || video.likes?.some(uid => String(uid) === String(req.user._id)));
      if (subDoc) {
        viewerSubscription = {
          subscribed: true,
          notificationPreference: subDoc.notificationPreference
        };
      }
    }

    res.json({
      video: {
        ...enriched,
        liked,
        viewerSubscription
      }
    });
  } catch (e) {
    next(e);
  }
}
