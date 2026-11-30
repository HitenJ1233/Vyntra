import { env } from './config/env.js';
import { connectDB, closeDB } from './config/db.js';
import { connectRedis, closeRedis } from './config/redis.js';
import { closeTranscodeQueue } from './services/transcodeQueue.js';
import { startMetricsFlushJob, stopMetricsFlushJob } from './workers/metricsFlushJob.js';
import { createApp } from './app.js';

const app = createApp();

Promise.all([connectDB(), connectRedis()])
  .then(() => {
    startMetricsFlushJob();
    const server = app.listen(env.PORT, () =>
      console.log(`Vyntra API running at http://localhost:${env.PORT}`)
    );
    const handleExit = async () => {
      server.close();
      await Promise.all([stopMetricsFlushJob(), closeDB(), closeRedis(), closeTranscodeQueue()]);
      process.exit(0);
    };
    process.on('SIGINT', handleExit);
    process.on('SIGTERM', handleExit);
    process.once('SIGUSR2', async () => {
      server.close();
      await Promise.all([stopMetricsFlushJob(), closeDB(), closeRedis()]);
      process.kill(process.pid, 'SIGUSR2');
    });
  })
  .catch(err => {
    console.error('Could not start API:', err.message);
    process.exit(1);
  });
