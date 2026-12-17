import express from 'express';
import { healthRouter } from './modules/health/health.routes';

// Builds the Express app WITHOUT starting it, so tests can use it directly.
export function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/health', healthRouter);
  return app;
}
