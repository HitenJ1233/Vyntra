import mongoose from 'mongoose';
import Video from '../models/Video.js';
import VideoMetrics from '../models/VideoMetrics.js';
import { getRedisClient, isRedisReady } from '../config/redis.js';

export const VIEW_DEDUP_TTL_SEC = 1800; // 30 minutes
export const REDIS_PENDING_VIEWS_KEY = 'vyntra:metrics:views:pending';
export const REDIS_PENDING_DAILY_KEY = 'vyntra:metrics:views:daily';

// In-memory fallback when Redis is disabled/unavailable in local dev or tests
const memoryDedup = new Map(); // dedupKey -> expiresAtMs
const memoryPendingViews = new Map(); // videoId -> count
const memoryPendingDaily = new Map(); // `${videoId}|${date}` -> count

let flushTimer = null;
let flushing = false;

export function utcDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function pruneMemoryDedup(now = Date.now()) {
  if (memoryDedup.size < 500) return;
  for (const [k, exp] of memoryDedup.entries()) {
    if (exp <= now) memoryDedup.delete(k);
  }
}

/**
 * Records a deduplicated view in Redis (or memory fallback) without writing to MongoDB per request.
 */
export async function recordBufferedView({ videoId, viewerKey, baseViewCount = 0 }) {
  const vid = String(videoId);
  const dateKey = utcDateKey();
  const dedupKey = `vyntra:view:dedup:${vid}:${viewerKey}`;
  const dailyField = `${vid}|${dateKey}`;
  const redis = getRedisClient();

  if (redis && isRedisReady()) {
    try {
      const setRes = await redis.set(dedupKey, '1', 'EX', VIEW_DEDUP_TTL_SEC, 'NX');
      const accepted = setRes === 'OK';
      let pendingTotal = 0;

      if (accepted) {
        const [totalPending] = await Promise.all([
          redis.hincrby(REDIS_PENDING_VIEWS_KEY, vid, 1),
          redis.hincrby(REDIS_PENDING_DAILY_KEY, dailyField, 1)
        ]);
        pendingTotal = Number(totalPending) || 0;
      } else {
        const raw = await redis.hget(REDIS_PENDING_VIEWS_KEY, vid);
        pendingTotal = Number(raw) || 0;
      }

      return {
        accepted,
        bufferedIn: 'redis',
        viewCount: Number(baseViewCount || 0) + pendingTotal
      };
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') {
        console.warn(`[metrics] Redis view buffer fallback (${err.message})`);
      }
    }
  }

  const now = Date.now();
  pruneMemoryDedup(now);
  const existingExp = memoryDedup.get(dedupKey) || 0;
  const accepted = existingExp <= now;

  if (accepted) {
    memoryDedup.set(dedupKey, now + VIEW_DEDUP_TTL_SEC * 1000);
    memoryPendingViews.set(vid, (memoryPendingViews.get(vid) || 0) + 1);
    memoryPendingDaily.set(dailyField, (memoryPendingDaily.get(dailyField) || 0) + 1);
  }

  const pendingTotal = memoryPendingViews.get(vid) || 0;
  return {
    accepted,
    bufferedIn: 'memory',
    viewCount: Number(baseViewCount || 0) + pendingTotal
  };
}

/**
 * Returns pending buffered view count for a single video (used for consistent reads before flush).
 */
export async function getPendingViewsForVideo(videoId) {
  const vid = String(videoId);
  const mem = memoryPendingViews.get(vid) || 0;
  const redis = getRedisClient();
  if (redis && isRedisReady()) {
    try {
      const raw = await redis.hget(REDIS_PENDING_VIEWS_KEY, vid);
      return mem + (Number(raw) || 0);
    } catch {
      return mem;
    }
  }
  return mem;
}

/**
 * Flushes all buffered view counts from Redis and memory into Video.viewCount and VideoMetrics.
 */
export async function flushBufferedMetrics() {
  if (flushing) return { flushedVideos: 0, flushedDaily: 0 };
  flushing = true;

  try {
    const totalIncrements = new Map();
    const dailyIncrements = new Map();

    // Drain in-memory buffer
    for (const [vid, count] of memoryPendingViews.entries()) {
      if (count > 0) totalIncrements.set(vid, (totalIncrements.get(vid) || 0) + count);
    }
    memoryPendingViews.clear();

    for (const [field, count] of memoryPendingDaily.entries()) {
      if (count > 0) dailyIncrements.set(field, (dailyIncrements.get(field) || 0) + count);
    }
    memoryPendingDaily.clear();

    // Drain Redis hash buffers atomically via RENAME/GET+DEL pattern
    const redis = getRedisClient();
    if (redis && isRedisReady()) {
      try {
        const drainHash = async key => {
          const tempKey = `${key}:draining:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;
          const exists = await redis.exists(key);
          if (!exists) return {};
          try {
            await redis.rename(key, tempKey);
          } catch {
            return {};
          }
          const data = await redis.hgetall(tempKey);
          await redis.del(tempKey);
          return data || {};
        };

        const [redisTotals, redisDaily] = await Promise.all([
          drainHash(REDIS_PENDING_VIEWS_KEY),
          drainHash(REDIS_PENDING_DAILY_KEY)
        ]);

        for (const [vid, raw] of Object.entries(redisTotals)) {
          const n = Number(raw) || 0;
          if (n > 0) totalIncrements.set(vid, (totalIncrements.get(vid) || 0) + n);
        }
        for (const [field, raw] of Object.entries(redisDaily)) {
          const n = Number(raw) || 0;
          if (n > 0) dailyIncrements.set(field, (dailyIncrements.get(field) || 0) + n);
        }
      } catch (err) {
        if (process.env.NODE_ENV !== 'test') {
          console.warn(`[metrics] Redis flush warning: ${err.message}`);
        }
      }
    }

    if (totalIncrements.size === 0 && dailyIncrements.size === 0) {
      return { flushedVideos: 0, flushedDaily: 0 };
    }

    const validVideoIds = [...totalIncrements.keys()].filter(id => mongoose.isValidObjectId(id));
    if (validVideoIds.length > 0) {
      const videoBulk = validVideoIds.map(vid => ({
        updateOne: {
          filter: { _id: vid },
          update: { $inc: { viewCount: totalIncrements.get(vid) } }
        }
      }));
      await Video.bulkWrite(videoBulk, { ordered: false });
    }

    const dailyVideoIds = [
      ...new Set(
        [...dailyIncrements.keys()]
          .map(k => k.split('|')[0])
          .filter(id => mongoose.isValidObjectId(id))
      )
    ];

    if (dailyVideoIds.length > 0) {
      const owners = await Video.find({ _id: { $in: dailyVideoIds } }).select('_id owner').lean();
      const ownerMap = new Map(owners.map(v => [String(v._id), v.owner]));
      const metricsBulk = [];

      for (const [field, count] of dailyIncrements.entries()) {
        const [vid, date] = field.split('|');
        const ownerId = ownerMap.get(vid);
        if (!ownerId || !date) continue;
        metricsBulk.push({
          updateOne: {
            filter: { video: vid, date },
            update: {
              $setOnInsert: { channelOwner: ownerId },
              $inc: { views: count }
            },
            upsert: true
          }
        });
      }

      if (metricsBulk.length > 0) {
        await VideoMetrics.bulkWrite(metricsBulk, { ordered: false });
      }
    }

    return {
      flushedVideos: totalIncrements.size,
      flushedDaily: dailyIncrements.size
    };
  } finally {
    flushing = false;
  }
}

export function resetMetricsBufferForTests() {
  memoryDedup.clear();
  memoryPendingViews.clear();
  memoryPendingDaily.clear();
}

export function startMetricsFlushJob(intervalMs = 15000) {
  if (flushTimer) return flushTimer;
  flushTimer = setInterval(() => {
    flushBufferedMetrics().catch(err => {
      if (process.env.NODE_ENV !== 'test') {
        console.warn(`[metrics] Scheduled flush error: ${err.message}`);
      }
    });
  }, intervalMs);
  if (typeof flushTimer.unref === 'function') {
    flushTimer.unref();
  }
  return flushTimer;
}

export async function stopMetricsFlushJob() {
  if (flushTimer) {
    clearInterval(flushTimer);
    flushTimer = null;
  }
  await flushBufferedMetrics().catch(() => {});
}
