import { Queue, type ConnectionOptions } from 'bullmq';
import { config } from './config';

// BullMQ = job queue stored in Redis. The API ADDS jobs; a separate worker process RUNS them.
// Why a separate process? Slow or scheduled work (like "free these berths in 5 minutes")
// must not depend on one API server staying alive, and must not slow down API requests.

export const LOCK_EXPIRY_QUEUE = 'lock-expiry';

// BullMQ wants plain connection settings (it creates its own Redis connections).
// maxRetriesPerRequest: null is REQUIRED by BullMQ workers: they block on Redis and must not time out.
export function bullConnection(): ConnectionOptions {
  const url = new URL(config.redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    password: url.password || undefined,
    db: url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0,
    maxRetriesPerRequest: null,
  };
}

// Created on first use, so importing this file (e.g. in tests) doesn't open a Redis connection.
let lockExpiryQueue: Queue | null = null;
export function getLockExpiryQueue(): Queue {
  lockExpiryQueue ??= new Queue(LOCK_EXPIRY_QUEUE, { connection: bullConnection() });
  return lockExpiryQueue;
}

// "Run expireBooking(bookingId) after delayMs". jobId = one job per booking, so scheduling twice is harmless.
export async function scheduleLockExpiry(bookingId: string, delayMs: number): Promise<void> {
  await getLockExpiryQueue().add(
    'expire',
    { bookingId },
    {
      jobId: `expire-${bookingId}`,
      delay: delayMs,
      attempts: 3, // retry if Mongo hiccups
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: true,
      removeOnFail: 100, // keep the last 100 failures for debugging
    },
  );
}

export async function closeQueues(): Promise<void> {
  await lockExpiryQueue?.close();
  lockExpiryQueue = null;
}
