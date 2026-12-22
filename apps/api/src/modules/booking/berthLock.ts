import type { ClientSession, Types } from 'mongoose';
import { BerthModel, type BerthType } from '../inventory/berth.model';
import type { ClassCode } from '../trains/journey.model';

// The heart of "zero double booking". Spec + proof: berthLock.db.test.ts (npm run test:db -w apps/api).

// Throw this when there aren't enough free berths. The booking service turns it into HTTP 409.
export class NoBerthsError extends Error {
  constructor(message = 'Not enough berths available') {
    super(message);
  }
}

export type LockRequest = {
  journeyId: Types.ObjectId;
  class: ClassCode;
  prefs: (BerthType | null)[]; // one entry per passenger, e.g. ['LB', null, 'UB']
  userId: Types.ObjectId; // who is locking (goes into berth.lockedBy)
  lockExpiresAt: Date; // goes into berth.lockExpiresAt
};

/**
 * Lock one AVAILABLE berth per passenger and return their ids, IN PASSENGER ORDER.
 * Runs inside a transaction the booking service already started, so every query gets `{ session }`.
 * Not enough berths -> throw NoBerthsError, and the transaction undoes the locks made so far.
 */
export async function lockBerths(req: LockRequest, session: ClientSession): Promise<Types.ObjectId[]> {
  // status: 'AVAILABLE' in the FILTER is the compare-and-set: MongoDB finds AND changes the berth in
  // one atomic step, so once one request has flipped it to LOCKED, nobody else's filter matches it.
  // (find() then update() would leave a gap where two requests both see AVAILABLE -> double booking.)
  const available = { journeyId: req.journeyId, class: req.class, status: 'AVAILABLE' as const };
  const lock = { $set: { status: 'LOCKED' as const, lockedBy: req.userId, lockExpiresAt: req.lockExpiresAt } };
  const opts = { session, returnDocument: 'after' as const };

  const berthIds: Types.ObjectId[] = [];
  // One passenger at a time: a transaction's session must not run queries in parallel.
  for (const pref of req.prefs) {
    // Preferred type first (uses the { journeyId, class, status, type } index), then any free berth.
    let berth = pref ? await BerthModel.findOneAndUpdate({ ...available, type: pref }, lock, opts) : null;
    berth ??= await BerthModel.findOneAndUpdate(available, lock, opts);
    if (!berth) throw new NoBerthsError(`Only ${berthIds.length} of ${req.prefs.length} berths available`);
    berthIds.push(berth._id);
  }
  return berthIds;
}

export type BookingToRelease = {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  passengers: { berthId?: Types.ObjectId | null }[];
};

/**
 * Called when an unpaid booking expires: turn its berths back to AVAILABLE. Returns how many were freed.
 * Runs inside a transaction (`{ session }`). Week 2: a freed berth will also trigger waitlist promotion.
 */
export async function releaseBerths(booking: BookingToRelease, session: ClientSession): Promise<number> {
  // RAC/WL passengers have no berth (berthId null), so skip them.
  const berthIds = booking.passengers.map((p) => p.berthId).filter((id): id is Types.ObjectId => id != null);
  if (berthIds.length === 0) return 0;

  const result = await BerthModel.updateMany(
    // Only berths that are STILL locked BY THIS USER. If the lock already ended and someone else has
    // locked the berth since, we must not free THEIR berth (that would cause a double booking).
    { _id: { $in: berthIds }, status: 'LOCKED', lockedBy: booking.userId },
    { $set: { status: 'AVAILABLE', lockedBy: null, lockExpiresAt: null } },
    { session },
  );
  return result.modifiedCount;
}
