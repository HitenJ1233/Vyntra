import { Worker } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../config/env.js';
import { connectDB, closeDB } from '../config/db.js';
import { TRANSCODE_QUEUE_NAME } from '../services/transcodeQueue.js';
import { processTranscodeJob } from '../services/transcoder.js';
import { logger } from '../utils/logger.js';

process.env.SERVICE_NAME = 'vyntra-worker';

export function startTranscodeWorker() {
  if (!env.REDIS_URL) {
    throw new Error('REDIS_URL is required to run the standalone transcode worker.');
  }

  const connection = new IORedis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true
  });

  const worker = new Worker(
    TRANSCODE_QUEUE_NAME,
    async job => {
      const { videoId, storageKey } = job.data;
      logger.info('Worker picked up transcode job', { jobId: job.id, videoId, attempt: job.attemptsMade + 1 });
      return processTranscodeJob({
        videoId,
        storageKey,
        onProgress: async ({ progress }) => {
          await job.updateProgress(progress).catch(() => {});
        }
      });
    },
    {
      connection,
      concurrency: env.TRANSCODE_CONCURRENCY || 2
    }
  );

  worker.on('completed', job => {
    logger.info('Worker completed job', { jobId: job.id, videoId: job.data?.videoId });
  });

  worker.on('failed', (job, err) => {
    logger.error('Worker failed job', {
      jobId: job?.id,
      videoId: job?.data?.videoId,
      error: err?.message
    });
  });

  return { worker, connection };
}

// Run standalone when invoked directly as `node src/workers/transcodeWorker.js`
const isDirectRun = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isDirectRun) {
  connectDB()
    .then(() => {
      const { worker, connection } = startTranscodeWorker();
      logger.info('Standalone transcode worker started', {
        concurrency: env.TRANSCODE_CONCURRENCY || 2,
        queue: TRANSCODE_QUEUE_NAME
      });

      const shutdown = async () => {
        logger.info('Shutting down transcode worker...');
        await worker.close();
        await connection.quit().catch(() => connection.disconnect());
        await closeDB();
        process.exit(0);
      };

      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch(err => {
      logger.error('Failed to start transcode worker', { error: err.message });
      process.exit(1);
    });
}
