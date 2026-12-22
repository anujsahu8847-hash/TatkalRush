import mongoose, { Types } from 'mongoose';
import { BerthModel } from '../inventory/berth.model';
import { lockBerths, NoBerthsError, releaseBerths, type LockRequest } from './berthLock';

// ===========================================================================================
//  The "exam" for YOUR lockBerths() and releaseBerths(). Uses a REAL MongoDB (transactions
//  can't be faked), in a separate database so your seed data is untouched.
//    npm run infra:up            (once)
//    npm run test:db -w apps/api
//  Skipped during plain `npm test` (and in CI) because it needs Docker.
// ===========================================================================================

const run = process.env.RUN_DB_TESTS ? describe : describe.skip;
const URI = process.env.MONGO_TEST_URI ?? 'mongodb://localhost:27017/tatkalrush_test?directConnection=true';

const journeyId = new Types.ObjectId();
const lockExpiresAt = new Date(Date.now() + 5 * 60_000);

// Runs lockBerths inside its own transaction, the same way the booking service does.
async function lockInTx(prefs: LockRequest['prefs'], userId = new Types.ObjectId()) {
  const session = await mongoose.startSession();
  try {
    let ids: Types.ObjectId[] = [];
    await session.withTransaction(async () => {
      ids = await lockBerths({ journeyId, class: '3A', prefs, userId, lockExpiresAt }, session);
    });
    return { ids, userId };
  } finally {
    await session.endSession();
  }
}

// Fresh berths before each test: types are given in berth order (berthNo 1, 2, 3...).
async function makeBerths(types: Array<'LB' | 'MB' | 'UB' | 'SL' | 'SU'>) {
  await BerthModel.deleteMany({});
  await BerthModel.insertMany(types.map((type, i) => ({ journeyId, class: '3A', coach: 'B1', berthNo: i + 1, type })));
}

const statuses = async () => (await BerthModel.find().sort({ berthNo: 1 }).lean()).map((b) => b.status);

run('lockBerths / releaseBerths (real MongoDB)', () => {
  beforeAll(async () => {
    await mongoose.connect(URI);
    await BerthModel.syncIndexes();
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('locks one berth per passenger and records who and until when', async () => {
    await makeBerths(['LB', 'MB', 'UB']);
    const { ids, userId } = await lockInTx([null, null]);

    expect(ids).toHaveLength(2);
    const locked = await BerthModel.find({ _id: { $in: ids } }).lean();
    for (const b of locked) {
      expect(b.status).toBe('LOCKED');
      expect(b.lockedBy?.toString()).toBe(userId.toString());
      expect(b.lockExpiresAt?.getTime()).toBe(lockExpiresAt.getTime());
    }
    expect(await BerthModel.countDocuments({ status: 'AVAILABLE' })).toBe(1);
  });

  it('gives the preferred type when free, any free berth when not, in passenger order', async () => {
    await makeBerths(['LB', 'MB', 'UB']);
    const { ids } = await lockInTx(['UB', 'SL']); // UB exists, SL doesn't -> fallback
    const [first, second] = await Promise.all(ids.map((id) => BerthModel.findById(id).lean()));
    expect(first!.type).toBe('UB');
    expect(['LB', 'MB']).toContain(second!.type);
  });

  it('all-or-nothing: 3 passengers but 2 berths -> NoBerthsError and NOTHING stays locked', async () => {
    await makeBerths(['LB', 'MB']);
    await expect(lockInTx([null, null, null])).rejects.toBeInstanceOf(NoBerthsError);
    expect(await statuses()).toEqual(['AVAILABLE', 'AVAILABLE']);
  });

  it('THE RACE: 50 users at the same moment for the last berth -> exactly 1 wins', async () => {
    await makeBerths(['LB']);
    const results = await Promise.allSettled(Array.from({ length: 50 }, () => lockInTx([null])));

    const wins = results.filter((r) => r.status === 'fulfilled');
    const losses = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(wins).toHaveLength(1);
    for (const l of losses) expect(l.reason).toBeInstanceOf(NoBerthsError);
    expect(await statuses()).toEqual(['LOCKED']);
  });

  it('releaseBerths frees only THIS booking\'s locks, never a berth someone else holds', async () => {
    await makeBerths(['LB', 'MB', 'UB']);
    const mine = await lockInTx([null, null]);
    // Simulate: my lock on berth 2 already expired and SOMEONE ELSE locked it since.
    const stranger = new Types.ObjectId();
    await BerthModel.updateOne({ _id: mine.ids[1] }, { $set: { lockedBy: stranger } });

    const session = await mongoose.startSession();
    let freed = 0;
    await session.withTransaction(async () => {
      freed = await releaseBerths(
        { _id: new Types.ObjectId(), userId: mine.userId, passengers: [{ berthId: mine.ids[0] }, { berthId: mine.ids[1] }, { berthId: null }] },
        session,
      );
    });
    await session.endSession();

    expect(freed).toBe(1);
    const [b0, b1] = await Promise.all(mine.ids.map((id) => BerthModel.findById(id).lean()));
    expect(b0).toMatchObject({ status: 'AVAILABLE', lockedBy: null, lockExpiresAt: null });
    expect(b1).toMatchObject({ status: 'LOCKED' });
    expect(b1!.lockedBy!.toString()).toBe(stranger.toString());
  });
});
