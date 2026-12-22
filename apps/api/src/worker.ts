import { logger } from './lib/logger';
import { connectMongo, disconnectMongo } from './lib/mongo';
import { closeQueues } from './lib/queues';
import { startLockExpiryWorker } from './workers/lockExpiry.worker';

// Entry point of the WORKER process (separate from the API):  npm run worker -w apps/api
async function main() {
  await connectMongo();
  const worker = await startLockExpiryWorker();

  const shutdown = async (signal: string) => {
    logger.info(`${signal} received, stopping worker`);
    await worker.close(); // waits for running jobs to finish
    await Promise.allSettled([closeQueues(), disconnectMongo()]);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.fatal({ err }, 'Worker failed to start');
  process.exit(1);
});
