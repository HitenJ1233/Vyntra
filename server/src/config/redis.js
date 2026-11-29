import Redis from 'ioredis';

let redisClient = null;
let redisReady = false;

/**
 * Returns the shared Redis client if REDIS_URL is configured, or null otherwise.
 */
export function getRedisClient(url = process.env.REDIS_URL?.trim()) {
  if (!url) return null;
  if (redisClient) return redisClient;

  redisClient = new Redis(url, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    retryStrategy(times) {
      if (times > 5) return null;
      return Math.min(times * 250, 2000);
    }
  });

  redisClient.on('ready', () => {
    redisReady = true;
  });

  redisClient.on('close', () => {
    redisReady = false;
  });

  redisClient.on('error', err => {
    redisReady = false;
    if (process.env.NODE_ENV !== 'test') {
      console.warn(`[redis] Connection warning: ${err.message}`);
    }
  });

  return redisClient;
}

export function isRedisReady() {
  return Boolean(redisClient && redisReady && redisClient.status === 'ready');
}

export async function connectRedis() {
  const client = getRedisClient();
  if (!client) return null;
  if (client.status === 'ready') return client;
  try {
    await client.ping();
    redisReady = true;
    return client;
  } catch (err) {
    redisReady = false;
    console.warn(`[redis] Unavailable at startup (${err.message}). Continuing without Redis.`);
    return null;
  }
}

export async function closeRedis() {
  if (!redisClient) return;
  const client = redisClient;
  redisClient = null;
  redisReady = false;
  try {
    await client.quit();
  } catch {
    client.disconnect();
  }
}
