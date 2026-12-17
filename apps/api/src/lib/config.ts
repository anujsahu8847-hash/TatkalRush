// All settings come from environment variables, with safe defaults for local dev.
export const config = {
  port: Number(process.env.PORT ?? 4000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  mongoUri: process.env.MONGO_URI ?? 'mongodb://localhost:27017/tatkalrush?directConnection=true',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
};
