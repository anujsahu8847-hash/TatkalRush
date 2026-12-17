import { Redis } from 'ioredis';
import { config } from './config';
import { logger } from './logger';

let client: Redis | null = null;

export async function connectRedis(): Promise<Redis> {
  client = new Redis(config.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 3 });
  client.on('error', (err) => logger.error({ err }, 'Redis error'));
  await client.connect();
  logger.info('Redis connected');
  return client;
}

export function getRedis(): Redis {
  if (!client) throw new Error('Redis not connected yet. Call connectRedis() first.');
  return client;
}

export async function isRedisUp(): Promise<boolean> {
  if (!client || client.status !== 'ready') return false;
  try {
    return (await client.ping()) === 'PONG';
  } catch {
    return false;
  }
}

export async function disconnectRedis(): Promise<void> {
  await client?.quit();
  client = null;
}
