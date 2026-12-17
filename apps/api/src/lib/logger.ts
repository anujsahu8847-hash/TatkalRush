import pino from 'pino';
import { config } from './config';

// Structured JSON logs (easy to search later). Pretty colours only in local dev.
export const logger = pino({
  level: config.nodeEnv === 'test' ? 'silent' : 'info',
  transport: config.nodeEnv === 'development' ? { target: 'pino-pretty' } : undefined,
});
