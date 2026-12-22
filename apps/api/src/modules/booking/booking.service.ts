import mongoose, { Types } from 'mongoose';
import { config } from '../../lib/config';
import { HttpError } from '../../lib/httpError';
import { logger } from '../../lib/logger';
import { scheduleLockExpiry } from '../../lib/queues';
import { BERTH_TYPES, BerthModel, type BerthType } from '../inventory/berth.model';
import { CLASS_CODES, JourneyModel, type ClassCode } from '../trains/journey.model';
import { lockBerths, NoBerthsError, releaseBerths } from './berthLock';
import { BookingEventModel } from './bookingEvent.model';
import { BookingModel, type Booking } from './booking.model';
import { generatePnr } from './pnr';

// ---------- Input checking ----------

export type PassengerInput = { name: string; age: number; pref: BerthType | null };
export type CreateBookingInput = { journeyId: string; class: ClassCode; passengers: PassengerInput[] };

const bad = (message: string) => new HttpError(400, 'BAD_BOOKING', message);

export function parseCreateBooking(body: unknown): CreateBookingInput {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.journeyId !== 'string' || !Types.ObjectId.isValid(b.journeyId)) throw bad('journeyId is invalid');
  if (!CLASS_CODES.includes(b.class as ClassCode)) throw bad(`class must be one of ${CLASS_CODES.join(', ')}`);
  if (!Array.isArray(b.passengers) || b.passengers.length < 1 || b.passengers.length > 4) {
    throw bad('Tatkal allows 1 to 4 passengers');
  }
  const passengers = b.passengers.map((raw, i): PassengerInput => {
    const p = (raw ?? {}) as Record<string, unknown>;
    const name = typeof p.name === 'string' ? p.name.trim() : '';
    if (name.length < 1 || name.length > 50) throw bad(`passenger ${i + 1}: name must be 1-50 characters`);
    if (!Number.isInteger(p.age) || (p.age as number) < 1 || (p.age as number) > 125) {
      throw bad(`passenger ${i + 1}: age must be a whole number 1-125`);
    }
    const pref = p.pref ?? null;
    if (pref !== null && !BERTH_TYPES.includes(pref as BerthType)) {
      throw bad(`passenger ${i + 1}: pref must be one of ${BERTH_TYPES.join(', ')}`);
    }
    return { name, age: p.age as number, pref: pref as BerthType | null };
  });
  return { journeyId: b.journeyId, class: b.class as ClassCode, passengers };
}

// The client makes up a random key (e.g. a UUID) per "Book" click and resends the SAME key on retries.
const IDEMPOTENCY_RE = /^[A-Za-z0-9_-]{8,100}$/;
export function parseIdempotencyKey(header: unknown): string {
  if (typeof header !== 'string' || !IDEMPOTENCY_RE.test(header)) {
    throw new HttpError(400, 'BAD_IDEMPOTENCY_KEY', 'Idempotency-Key header is required (8-100 letters, digits, - or _)');
  }
  return header;
}

// ---------- What the client sees ----------

type BookingRow = Booking & { _id: Types.ObjectId };

export type BookingView = {
  id: string;
  pnr: string;
  status: string;
  journeyId: string;
  class: string;
  amount: number;
  expiresAt: Date;
  passengers: {
    name: string;
    age: number;
    seatStatus: string | null;
    berth: { coach: string; berthNo: number; type: string } | null;
  }[];
};

async function toView(b: BookingRow): Promise<BookingView> {
  // One query for all berths of this booking, to show "B1 / 23 / LB".
  const ids = b.passengers.map((p) => p.berthId).filter((id): id is Types.ObjectId => id != null);
  const berths = ids.length ? await BerthModel.find({ _id: { $in: ids } }).lean() : [];
  const byId = new Map(berths.map((x) => [x._id.toString(), x]));
  return {
    id: b._id.toString(),
    pnr: b.pnr,
    status: b.status,
    journeyId: b.journeyId.toString(),
    class: b.class,
    amount: b.amount,
    expiresAt: b.expiresAt,
    passengers: b.passengers.map((p) => {
      const berth = p.berthId ? byId.get(p.berthId.toString()) : undefined;
      return {
        name: p.name,
        age: p.age,
        seatStatus: p.seatStatus ?? null,
        berth: berth ? { coach: berth.coach, berthNo: berth.berthNo, type: berth.type } : null,
      };
    }),
  };
}

// MongoDB error 11000 = "duplicate key": a unique index said no. keyPattern tells us WHICH index.
function duplicateKeyField(err: unknown): string | null {
  const e = err as { code?: number; keyPattern?: Record<string, unknown> };
  return e?.code === 11000 ? Object.keys(e.keyPattern ?? {})[0] ?? 'unknown' : null;
}

// ---------- Create booking ----------

export async function createBooking(
  userId: string,
  input: CreateBookingInput,
  idempotencyKey: string,
  now: Date = new Date(),
): Promise<{ booking: BookingView; replayed: boolean }> {
  const userOid = new Types.ObjectId(userId);

  // 1. Same key seen before? Then this is a RETRY: return the first result, don't book again.
  const replay = await findReplay(userOid, idempotencyKey);
  if (replay) return { booking: replay, replayed: true };

  // 2. Journey and class must exist, and Tatkal must be open (by SERVER time).
  const journey = await JourneyModel.findById(input.journeyId).lean();
  if (!journey) throw new HttpError(404, 'JOURNEY_NOT_FOUND', 'Journey not found');
  const cls = journey.classes.find((c) => c.code === input.class);
  if (!cls) throw new HttpError(400, 'CLASS_NOT_ON_TRAIN', `This train has no ${input.class} class`);
  if (now < cls.tatkalOpenAt) {
    throw new HttpError(403, 'TATKAL_NOT_OPEN', `Tatkal for ${input.class} opens at ${cls.tatkalOpenAt.toISOString()}`);
  }
  if (now >= journey.departsAt) throw new HttpError(403, 'TRAIN_DEPARTED', 'This train has already left');

  // 3. One unpaid booking per user. This check gives a nice error early; the partial unique
  //    index on bookings is the real guard against two parallel requests (see booking.model.ts).
  if (await BookingModel.exists({ userId: userOid, status: 'PENDING_PAYMENT' })) {
    throw new HttpError(409, 'ACTIVE_BOOKING_EXISTS', 'You already have an unpaid booking. Pay or let it expire first.');
  }

  // 4. The transaction: lock berths + create booking + write audit event, ALL OR NOTHING.
  //    If anything throws, MongoDB undoes every write made with this session.
  const expiresAt = new Date(now.getTime() + config.lockTtlSec * 1000);
  const session = await mongoose.startSession();
  let created: BookingRow | null = null;
  try {
    // withTransaction also RETRIES automatically on temporary errors (e.g. two transactions
    // touching the same berth = "write conflict"), so the callback must be safe to run twice.
    await session.withTransaction(async () => {
      const berthIds = await lockBerths(
        {
          journeyId: journey._id,
          class: input.class,
          prefs: input.passengers.map((p) => p.pref),
          userId: userOid,
          lockExpiresAt: expiresAt,
        },
        session,
      );
      const [booking] = await BookingModel.create(
        [
          {
            pnr: generatePnr(),
            userId: userOid,
            journeyId: journey._id,
            class: input.class,
            status: 'PENDING_PAYMENT',
            passengers: input.passengers.map((p, i) => ({ ...p, berthId: berthIds[i], seatStatus: 'CNF' })),
            amount: cls.fare * input.passengers.length,
            expiresAt,
            idempotencyKey,
          },
        ],
        { session },
      );
      await BookingEventModel.create(
        [{ bookingId: booking!._id, type: 'BOOKING_CREATED', data: { berthIds, expiresAt } }],
        { session },
      );
      created = booking!.toObject() as BookingRow;
    });
  } catch (err) {
    if (err instanceof NoBerthsError) {
      // Week 2: instead of failing, give RAC / WL here.
      throw new HttpError(409, 'NO_BERTHS', 'Not enough berths left for all passengers');
    }
    const field = duplicateKeyField(err);
    if (field === 'idempotencyKey') {
      // Two copies of the SAME request raced each other; the other one won. Return its result.
      const winner = await findReplay(userOid, idempotencyKey);
      if (winner) return { booking: winner, replayed: true };
    }
    if (field === 'userId') {
      throw new HttpError(409, 'ACTIVE_BOOKING_EXISTS', 'You already have an unpaid booking. Pay or let it expire first.');
    }
    if (field === 'pnr') throw new HttpError(503, 'PNR_CLASH', 'Please retry'); // ~1 in a billion
    throw err;
  } finally {
    await session.endSession();
  }
  const booking = created as BookingRow | null;
  if (!booking) throw new Error('Transaction finished without a booking');

  // 5. AFTER commit: schedule "free the berths if unpaid" at expiresAt.
  //    If Redis is down this fails, but the sweeper job (every 30 s) still finds the booking
  //    by its expiresAt in MongoDB. So we log and carry on instead of failing the booking.
  try {
    await scheduleLockExpiry(booking._id.toString(), config.lockTtlSec * 1000);
  } catch (err) {
    logger.warn({ err, bookingId: booking._id }, 'Could not schedule lock expiry; sweeper will handle it');
  }

  return { booking: await toView(booking), replayed: false };
}

async function findReplay(userId: Types.ObjectId, idempotencyKey: string): Promise<BookingView | null> {
  const existing = (await BookingModel.findOne({ idempotencyKey }).lean()) as BookingRow | null;
  if (!existing) return null;
  // Someone else's key? Don't show them that booking.
  if (!existing.userId.equals(userId)) {
    throw new HttpError(409, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used');
  }
  return toView(existing);
}

// ---------- Read ----------

export async function getMyBooking(userId: string, pnr: string): Promise<BookingView> {
  if (!/^\d{10}$/.test(pnr)) throw new HttpError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
  const b = (await BookingModel.findOne({ pnr }).lean()) as BookingRow | null;
  // Same 404 for "doesn't exist" and "not yours": don't reveal which PNRs exist.
  if (!b || b.userId.toString() !== userId) throw new HttpError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
  return toView(b);
}

export async function listMyBookings(userId: string): Promise<BookingView[]> {
  const rows = (await BookingModel.find({ userId: new Types.ObjectId(userId) })
    .sort({ createdAt: -1 })
    .limit(20)
    .lean()) as BookingRow[];
  return Promise.all(rows.map(toView));
}

// ---------- Lock expiry (called by the BullMQ worker) ----------

// Expire ONE booking if it's still unpaid and its time is up. Returns true if it expired it.
// Safe to call many times for the same booking (the delayed job AND the sweeper may both call it):
// the conditional update below only matches while status is still PENDING_PAYMENT.
export async function expireBooking(bookingId: string, now: Date = new Date()): Promise<boolean> {
  const session = await mongoose.startSession();
  let expired = false;
  try {
    await session.withTransaction(async () => {
      expired = false; // reset in case withTransaction retries this callback
      const booking = await BookingModel.findOneAndUpdate(
        { _id: bookingId, status: 'PENDING_PAYMENT', expiresAt: { $lte: now } },
        { $set: { status: 'EXPIRED' } },
        { session, returnDocument: 'after' },
      );
      if (!booking) return; // already paid, cancelled or expired: nothing to do
      const freed = await releaseBerths(booking, session);
      await BookingEventModel.create([{ bookingId: booking._id, type: 'LOCK_EXPIRED', data: { freed } }], { session });
      expired = true;
    });
  } finally {
    await session.endSession();
  }
  if (expired) logger.info({ bookingId }, 'Booking expired, berths released');
  return expired;
}

// Safety net that runs every 30 s: catches bookings whose delayed job was lost
// (Redis restart, worker down, scheduling failed). Uses the { status, expiresAt } index.
export async function sweepExpiredBookings(now: Date = new Date(), batch = 100): Promise<number> {
  const due = await BookingModel.find({ status: 'PENDING_PAYMENT', expiresAt: { $lte: now } })
    .select({ _id: 1 })
    .limit(batch)
    .lean();
  let count = 0;
  for (const b of due) {
    try {
      if (await expireBooking(b._id.toString(), now)) count++;
    } catch (err) {
      logger.error({ err, bookingId: b._id }, 'Sweeper could not expire booking'); // try the rest anyway
    }
  }
  return count;
}
