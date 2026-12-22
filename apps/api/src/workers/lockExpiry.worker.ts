import { Worker, type Job } from 'bullmq';
import { logger } from '../lib/logger';
import { bullConnection, getLockExpiryQueue, LOCK_EXPIRY_QUEUE } from '../lib/queues';
import { expireBooking, sweepExpiredBookings } from '../modules/booking/booking.service';

export const SWEEP_EVERY_MS = 30_000;

// Two kinds of jobs on one queue:
//  'expire' -> one booking, scheduled 5 min after it was created (the fast, exact path)
//  'sweep'  -> every 30 s, catches anything the 'expire' jobs missed (the safety net)
async function process(job: Job) {
  if (job.name === 'expire') return { expired: await expireBooking(job.data.bookingId) };
  if (job.name === 'sweep') return { expired: await sweepExpiredBookings() };
  throw new Error(`Unknown job ${job.name}`);
}

export async function startLockExpiryWorker(): Promise<Worker> {
  // A "job scheduler" = repeating job. upsert = create or update, so restarting the worker
  // (or running 3 workers) still gives ONE sweep every 30 s, not three.
  await getLockExpiryQueue().upsertJobScheduler('sweeper', { every: SWEEP_EVERY_MS }, { name: 'sweep' });

  const worker = new Worker(LOCK_EXPIRY_QUEUE, process, { connection: bullConnection(), concurrency: 5 });
  worker.on('failed', (job, err) => logger.error({ err, jobId: job?.id, name: job?.name }, 'Job failed'));
  worker.on('completed', (job, result) => {
    if (job.name === 'expire' || (result as { expired: number }).expired) logger.info({ name: job.name, result }, 'Job done');
  });
  logger.info('Lock-expiry worker started');
  return worker;
}
