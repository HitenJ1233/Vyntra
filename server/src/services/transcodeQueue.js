import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { processTranscodeJob } from './transcoder.js';

export const TRANSCODE_QUEUE_NAME = 'vyntra-transcode';

let queueInstance = null;
let queueConnection = null;

/**
 * Creates or returns a BullMQ Queue backed by REDIS_URL.
 * Returns null if REDIS_URL is not configured (local demo fallback).
 */
export function getTranscodeQueue() {
  if (!env.REDIS_URL) return null;
  if (queueInstance) return queueInstance;

  queueConnection = new IORedis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true
  });

  queueInstance = new Queue(TRANSCODE_QUEUE_NAME, {
    connection: queueConnection,
    defaultJobOptions: {
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 5000
      },
      removeOnComplete: { age: 3600, count: 500 },
      removeOnFail: { age: 86400, count: 500 }
    }
  });

  return queueInstance;
}

/**
 * Enqueues an idempotent transcode job on BullMQ+Redis, or falls back to
 * in-process execution when REDIS_URL is not configured.
 */
export async function enqueueTranscodeJob({ videoId, storageKey }) {
  const jobId = `transcode_${videoId}`;
  const queue = getTranscodeQueue();

  if (queue) {
    const existing = await queue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === 'failed' || state === 'completed') {
        await existing.remove();
      } else {
        logger.info('Reusing existing active transcode job', { videoId, jobId, state });
        return { jobId, mode: 'bullmq' };
      }
    }

    await queue.add('transcode-video', { videoId: String(videoId), storageKey }, { jobId });
    logger.info('Enqueued BullMQ transcode job', { videoId, jobId, storageKey });
    return { jobId, mode: 'bullmq' };
  }

  logger.warn('REDIS_URL not set; running transcode job in-process', { videoId, jobId });
  setImmediate(() => {
    processTranscodeJob({ videoId: String(videoId), storageKey }).catch(err => {
      logger.error('In-process transcode fallback failed', { videoId, error: err.message });
    });
  });

  return { jobId, mode: 'in-process' };
}

export async function closeTranscodeQueue() {
  if (queueInstance) {
    await queueInstance.close().catch(() => {});
    queueInstance = null;
  }
  if (queueConnection) {
    await queueConnection.quit().catch(() => queueConnection.disconnect());
    queueConnection = null;
  }
}
