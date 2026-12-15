import crypto from 'node:crypto';
import mongoose from 'mongoose';
import Video from '../models/Video.js';
import Like from '../models/Like.js';
import Subscription from '../models/Subscription.js';
import WatchEvent from '../models/WatchEvent.js';
import VideoMetrics from '../models/VideoMetrics.js';
import { AppError } from '../middleware/errors.js';
import {
  flushBufferedMetrics,
  recordBufferedView,
  utcDateKey
} from '../workers/metricsFlushJob.js';

function computeViewerKey(req) {
  if (req.user?._id) return `u:${req.user._id}`;
  const sessionHeader = req.headers['x-vyntra-session'];
  if (typeof sessionHeader === 'string' && sessionHeader.trim()) {
    return `s:${crypto.createHash('sha1').update(sessionHeader.trim()).digest('hex').slice(0, 16)}`;
  }
  const ip =
    req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
    req.ip ||
    req.socket?.remoteAddress ||
    'unknown';
  const ua = req.headers['user-agent'] || '';
  return `ip:${crypto.createHash('sha1').update(`${ip}:${ua}`).digest('hex').slice(0, 20)}`;
}

function extractCoarseCountry(req) {
  const candidates = [
    req.headers['cf-ipcountry'],
    req.headers['cloudfront-viewer-country'],
    req.headers['x-vercel-ip-country'],
    req.headers['x-country-code']
  ];
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const code = raw.trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'T1') {
      return code;
    }
  }
  return 'UNKNOWN';
}

function computeRetentionBucket(positionSec, durationSec) {
  if (!durationSec || durationSec <= 0) return '0-25%';
  const ratio = Math.min(1, Math.max(0, positionSec / durationSec));
  if (ratio >= 0.75) return '75-100%';
  if (ratio >= 0.5) return '50-75%';
  if (ratio >= 0.25) return '25-50%';
  return '0-25%';
}

function parseDateRange(query) {
  const preset = ['7d', '30d', '90d', 'custom'].includes(query.range) ? query.range : '30d';
  const now = new Date();
  let fromDate;
  let toDate;

  if (preset === 'custom') {
    if (!query.from || !query.to) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Custom range requires both from and to dates.');
    }
    fromDate = new Date(`${query.from}T00:00:00.000Z`);
    toDate = new Date(`${query.to}T23:59:59.999Z`);
    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid custom date format. Use YYYY-MM-DD.');
    }
    if (fromDate > toDate) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Start date must not be after end date.');
    }
    const maxSpanMs = 366 * 86400000;
    if (toDate.getTime() - fromDate.getTime() > maxSpanMs) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Custom date range cannot exceed 366 days.');
    }
  } else {
    const days = preset === '7d' ? 7 : preset === '90d' ? 90 : 30;
    toDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999));
    fromDate = new Date(toDate.getTime() - (days - 1) * 86400000);
    fromDate.setUTCHours(0, 0, 0, 0);
  }

  return { preset, fromDate, toDate };
}

function enumerateDateKeys(fromDate, toDate) {
  const keys = [];
  const cursor = new Date(Date.UTC(fromDate.getUTCFullYear(), fromDate.getUTCMonth(), fromDate.getUTCDate()));
  const end = new Date(Date.UTC(toDate.getUTCFullYear(), toDate.getUTCMonth(), toDate.getUTCDate()));
  while (cursor <= end) {
    keys.push(utcDateKey(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return keys;
}

export async function trackVideoView(req, res, next) {
  try {
    const videoId = req.params.videoId || req.params.id;
    if (!mongoose.isValidObjectId(videoId)) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid video identifier.');
    }

    const video = await Video.findById(videoId).select('_id viewCount');
    if (!video) {
      throw new AppError(404, 'NOT_FOUND', 'Video not found.');
    }

    const result = await recordBufferedView({
      videoId: video._id,
      viewerKey: computeViewerKey(req),
      baseViewCount: video.viewCount || 0
    });

    res.json({
      accepted: result.accepted,
      viewCount: result.viewCount
    });
  } catch (e) {
    next(e);
  }
}

export async function ingestWatchEvent(req, res, next) {
  try {
    const { videoId, watchedSeconds, positionSec = 0, durationSec = 0, sessionId = '' } = req.body;
    if (!mongoose.isValidObjectId(videoId)) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid video identifier.');
    }

    const video = await Video.findById(videoId).select('_id owner durationSec');
    if (!video) {
      throw new AppError(404, 'NOT_FOUND', 'Video not found.');
    }

    const effectiveDuration = Math.max(0, Number(durationSec) || video.durationSec || 0);
    const safeWatched = Math.min(3600, Math.max(0, Number(watchedSeconds) || 0));
    const safePosition = Math.max(0, Number(positionSec) || 0);
    const retentionBucket = computeRetentionBucket(safePosition, effectiveDuration);
    const country = extractCoarseCountry(req);
    const date = utcDateKey();

    await Promise.all([
      WatchEvent.create({
        video: video._id,
        channelOwner: video.owner,
        user: req.user?._id || null,
        sessionId: String(sessionId || '').slice(0, 120),
        watchedSeconds: safeWatched,
        positionSec: safePosition,
        durationSec: effectiveDuration,
        retentionBucket,
        country,
        occurredAt: new Date()
      }),
      VideoMetrics.updateOne(
        { video: video._id, date },
        {
          $setOnInsert: { channelOwner: video.owner },
          $inc: {
            watchTimeSeconds: safeWatched,
            watchEventsCount: 1
          }
        },
        { upsert: true }
      )
    ]);

    res.status(202).json({ recorded: true });
  } catch (e) {
    next(e);
  }
}

export async function getStudioAnalytics(req, res, next) {
  try {
    // Ensure latest buffered views are persisted before aggregating analytics
    await flushBufferedMetrics();

    const { preset, fromDate, toDate } = parseDateRange(req.query);
    const fromKey = utcDateKey(fromDate);
    const toKey = utcDateKey(toDate);
    const ownerId = req.user._id;

    const ownerVideos = await Video.find({ owner: ownerId })
      .select('_id title durationSec viewCount likes')
      .lean();
    const videoIds = ownerVideos.map(v => v._id);
    const videoTitleMap = new Map(ownerVideos.map(v => [String(v._id), v.title]));

    const dateKeys = enumerateDateKeys(fromDate, toDate);
    const defaultRetention = [
      { bucket: '0-25%', viewerPercent: 0 },
      { bucket: '25-50%', viewerPercent: 0 },
      { bucket: '50-75%', viewerPercent: 0 },
      { bucket: '75-100%', viewerPercent: 0 }
    ];

    if (videoIds.length === 0) {
      return res.json({
        range: {
          preset,
          from: fromDate.toISOString(),
          to: toDate.toISOString()
        },
        summary: {
          views: 0,
          watchTimeSeconds: 0,
          avgWatchDurationSeconds: 0,
          avgRetentionPercent: 0,
          likes: 0,
          subscribersGained: 0
        },
        timeseries: dateKeys.map(date => ({ date, views: 0, watchTimeSeconds: 0 })),
        retention: defaultRetention,
        geography: [],
        topVideos: [],
        timestamp: new Date().toISOString()
      });
    }

    const [dailyMetrics, watchEvents, likesInPeriod, subscribersGained] = await Promise.all([
      VideoMetrics.find({
        channelOwner: ownerId,
        date: { $gte: fromKey, $lte: toKey }
      }).lean(),
      WatchEvent.find({
        channelOwner: ownerId,
        occurredAt: { $gte: fromDate, $lte: toDate }
      }).lean(),
      Like.countDocuments({
        video: { $in: videoIds },
        createdAt: { $gte: fromDate, $lte: toDate }
      }),
      Subscription.countDocuments({
        channelOwner: ownerId,
        createdAt: { $gte: fromDate, $lte: toDate }
      })
    ]);

    const seriesMap = new Map(dateKeys.map(date => [date, { date, views: 0, watchTimeSeconds: 0 }]));
    const videoStatsMap = new Map();

    const ensureVideoStat = vid => {
      const key = String(vid);
      if (!videoStatsMap.has(key)) {
        videoStatsMap.set(key, {
          videoId: key,
          title: videoTitleMap.get(key) || 'Untitled video',
          views: 0,
          watchTimeSeconds: 0,
          retentionSum: 0,
          retentionSamples: 0
        });
      }
      return videoStatsMap.get(key);
    };

    let totalViews = 0;
    let totalWatchTimeFromMetrics = 0;

    for (const metric of dailyMetrics) {
      const vCount = metric.views || 0;
      const wTime = metric.watchTimeSeconds || 0;
      totalViews += vCount;
      totalWatchTimeFromMetrics += wTime;

      const dayRow = seriesMap.get(metric.date);
      if (dayRow) {
        dayRow.views += vCount;
        dayRow.watchTimeSeconds += wTime;
      }

      const vStat = ensureVideoStat(metric.video);
      vStat.views += vCount;
      vStat.watchTimeSeconds += wTime;
    }

    const retentionCounts = new Map([
      ['0-25%', 0],
      ['25-50%', 0],
      ['50-75%', 0],
      ['75-100%', 0]
    ]);
    const geoMap = new Map();
    const sessionKeys = new Set();
    let totalEventWatchTime = 0;
    let retentionRatioSum = 0;
    let retentionRatioCount = 0;

    for (const ev of watchEvents) {
      const watched = ev.watchedSeconds || 0;
      totalEventWatchTime += watched;

      const sessionIdentifier = ev.sessionId || (ev.user ? `u:${ev.user}` : String(ev._id));
      sessionKeys.add(`${ev.video}:${sessionIdentifier}`);

      if (retentionCounts.has(ev.retentionBucket)) {
        retentionCounts.set(ev.retentionBucket, retentionCounts.get(ev.retentionBucket) + 1);
      }

      const pct =
        ev.durationSec > 0 ? Math.min(100, Math.max(0, (ev.positionSec / ev.durationSec) * 100)) : 0;
      if (ev.durationSec > 0) {
        retentionRatioSum += pct;
        retentionRatioCount += 1;
      }

      const vStat = ensureVideoStat(ev.video);
      if (ev.durationSec > 0) {
        vStat.retentionSum += pct;
        vStat.retentionSamples += 1;
      }

      const country = ev.country || 'UNKNOWN';
      if (!geoMap.has(country)) {
        geoMap.set(country, { country, views: 0, watchTimeSeconds: 0 });
      }
      const gRow = geoMap.get(country);
      gRow.watchTimeSeconds += watched;
      gRow.views += 1;
    }

    const effectiveWatchTime = Math.max(totalWatchTimeFromMetrics, totalEventWatchTime);
    const totalRetentionEvents = [...retentionCounts.values()].reduce((a, b) => a + b, 0);

    // Cumulative retention funnel: share of events reaching at least each quartile
    const c75 = retentionCounts.get('75-100%') || 0;
    const c50 = c75 + (retentionCounts.get('50-75%') || 0);
    const c25 = c50 + (retentionCounts.get('25-50%') || 0);
    const c0 = totalRetentionEvents;

    const retention =
      totalRetentionEvents > 0
        ? [
            { bucket: '0-25%', viewerPercent: Number(((c0 / totalRetentionEvents) * 100).toFixed(1)) },
            { bucket: '25-50%', viewerPercent: Number(((c25 / totalRetentionEvents) * 100).toFixed(1)) },
            { bucket: '50-75%', viewerPercent: Number(((c50 / totalRetentionEvents) * 100).toFixed(1)) },
            { bucket: '75-100%', viewerPercent: Number(((c75 / totalRetentionEvents) * 100).toFixed(1)) }
          ]
        : defaultRetention;

    const denominatorSessions = Math.max(totalViews, sessionKeys.size, 1);
    const avgWatchDurationSeconds =
      effectiveWatchTime > 0 ? Math.round(effectiveWatchTime / denominatorSessions) : 0;
    const avgRetentionPercent =
      retentionRatioCount > 0 ? Number((retentionRatioSum / retentionRatioCount).toFixed(1)) : 0;

    const geography = [...geoMap.values()]
      .sort((a, b) => b.watchTimeSeconds - a.watchTimeSeconds || b.views - a.views)
      .slice(0, 12);

    const topVideos = [...videoStatsMap.values()]
      .map(v => ({
        videoId: v.videoId,
        title: v.title,
        views: v.views,
        watchTimeSeconds: Math.round(v.watchTimeSeconds),
        avgRetentionPercent:
          v.retentionSamples > 0
            ? Number((v.retentionSum / v.retentionSamples).toFixed(1))
            : 0
      }))
      .sort((a, b) => b.views - a.views || b.watchTimeSeconds - a.watchTimeSeconds)
      .slice(0, 10);

    res.json({
      range: {
        preset,
        from: fromDate.toISOString(),
        to: toDate.toISOString()
      },
      summary: {
        views: totalViews,
        watchTimeSeconds: Math.round(effectiveWatchTime),
        avgWatchDurationSeconds,
        avgRetentionPercent,
        likes: likesInPeriod,
        subscribersGained
      },
      timeseries: [...seriesMap.values()],
      retention,
      geography,
      topVideos,
      timestamp: new Date().toISOString()
    });
  } catch (e) {
    next(e);
  }
}
