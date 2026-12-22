import { createApp } from './app';
import { config } from './lib/config';
import { logger } from './lib/logger';
import { connectMongo, disconnectMongo } from './lib/mongo';
import { connectRedis, disconnectRedis } from './lib/redis';
import { closeQueues } from './lib/queues';

async function main() {
  await connectMongo();
  await connectRedis();

  const server = createApp().listen(config.port, () => {
    logger.info(`API listening on http://localhost:${config.port}`);
  });

  // Graceful shutdown: finish open requests, then close DB connections.
  const shutdown = async (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    server.close();
    await Promise.allSettled([disconnectMongo(), disconnectRedis(), closeQueues()]);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start API');
  process.exit(1);
});
