import express from 'express';
import { errorHandler } from './middleware/errorHandler';
import { authRouter } from './modules/auth/auth.routes';
import { bookingRouter } from './modules/booking/booking.routes';
import { healthRouter } from './modules/health/health.routes';
import { trainsRouter } from './modules/trains/trains.routes';

// Builds the Express app WITHOUT starting it, so tests can use it directly.
export function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/health', healthRouter);
  app.use('/auth', authRouter);
  app.use('/trains', trainsRouter);
  app.use('/bookings', bookingRouter);
  app.use(errorHandler); // must be last
  return app;
}
