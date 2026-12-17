import mongoose from 'mongoose';
import { config } from './config';
import { logger } from './logger';

export async function connectMongo(): Promise<void> {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
  logger.info('MongoDB connected');
}

// readyState 1 = connected
export function isMongoUp(): boolean {
  return mongoose.connection.readyState === 1;
}

export async function disconnectMongo(): Promise<void> {
  await mongoose.disconnect();
}
