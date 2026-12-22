const nodeEnv = process.env.NODE_ENV ?? 'development';
const jwtSecret = process.env.JWT_SECRET ?? 'dev-only-secret-change-me';

// Never run production with the default secret: anyone could forge login tokens.
if (nodeEnv === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production');
}

// All settings come from environment variables, with safe defaults for local dev.
export const config = {
  port: Number(process.env.PORT ?? 4000),
  nodeEnv,
  mongoUri: process.env.MONGO_URI ?? 'mongodb://localhost:27017/tatkalrush?directConnection=true',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  jwtSecret,
  jwtExpiresInSec: Number(process.env.JWT_EXPIRES_IN_SEC ?? 60 * 60), // 1 hour
  lockTtlSec: Number(process.env.LOCK_TTL_SEC ?? 5 * 60), // pay within 5 minutes or the berths are freed
};
