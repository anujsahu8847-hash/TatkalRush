import { isMongoUp } from '../../lib/mongo';
import { isRedisUp } from '../../lib/redis';

export type HealthReport = {
  status: 'ok' | 'degraded';
  mongo: 'up' | 'down';
  redis: 'up' | 'down';
  uptimeSec: number;
};

// Service = the actual logic. No Express objects here, so it's easy to test.
export async function getHealth(): Promise<HealthReport> {
  const mongo = isMongoUp();
  const redis = await isRedisUp();
  return {
    status: mongo && redis ? 'ok' : 'degraded',
    mongo: mongo ? 'up' : 'down',
    redis: redis ? 'up' : 'down',
    uptimeSec: Math.round(process.uptime()),
  };
}
