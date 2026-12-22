// WEEK 1 EXAM (brief section 10): 1,000 parallel requests for the LAST berth -> exactly 1 success.
//
// Needs: npm run infra:up, npm run seed, and the API running (npm run dev).
// Run:   npm run race-test            (or RACE_USERS=200 npm run race-test)
//
// It CHANGES the seed data (marks berths booked, adds users), so run `npm run seed` afterwards.
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { config } from '../apps/api/src/lib/config';
import { connectMongo, disconnectMongo } from '../apps/api/src/lib/mongo';
import { UserModel } from '../apps/api/src/modules/auth/user.model';
import { BerthModel } from '../apps/api/src/modules/inventory/berth.model';
import { BookingModel } from '../apps/api/src/modules/booking/booking.model';
import { JourneyModel } from '../apps/api/src/modules/trains/journey.model';

const USERS = Number(process.env.RACE_USERS ?? 1000);
const API = process.env.API_URL ?? 'http://localhost:4000';
const CLASS = '3A';

async function main() {
  if (config.nodeEnv === 'production') throw new Error('Refusing to run in production');
  await connectMongo();

  // 1. Pick a seeded journey that has 3A, and open its Tatkal window NOW.
  const journey = await JourneyModel.findOne({ 'classes.code': CLASS }).sort({ departsAt: -1 }).lean();
  if (!journey) throw new Error('No journey found. Run `npm run seed` first.');
  await JourneyModel.updateOne(
    { _id: journey._id, 'classes.code': CLASS },
    { $set: { 'classes.$.tatkalOpenAt': new Date(Date.now() - 60_000) } }, // $ = the matched class
  );

  // 2. Leave exactly ONE berth available; everything else is "already sold".
  await BookingModel.deleteMany({ journeyId: journey._id });
  await BerthModel.updateMany(
    { journeyId: journey._id, class: CLASS },
    { $set: { status: 'BOOKED', lockedBy: null, lockExpiresAt: null } },
  );
  const last = await BerthModel.findOneAndUpdate(
    { journeyId: journey._id, class: CLASS },
    { $set: { status: 'AVAILABLE' } },
    { returnDocument: 'after' },
  );
  console.log(`Journey ${journey.trainNo} ${journey.date}, ${CLASS}: last berth = ${last!.coach}/${last!.berthNo}`);

  // 3. USERS different users (one booking per user is allowed). Phones 7000000000, 7000000001...
  const phones = Array.from({ length: USERS }, (_, i) => String(7_000_000_000 + i));
  await UserModel.deleteMany({ phone: { $in: phones } });
  const users = await UserModel.insertMany(phones.map((phone) => ({ phone, isVerified: true })));
  // Skip OTP: sign tokens directly with the same secret the API uses (test-only shortcut).
  const tokens = users.map((u) => jwt.sign({ sub: u._id.toString() }, config.jwtSecret));

  // 4. FIRE: all requests start together.
  console.log(`Sending ${USERS} parallel booking requests to ${API} ...`);
  const started = Date.now();
  const results = await Promise.all(
    tokens.map(async (token) => {
      try {
        const res = await fetch(`${API}/bookings`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'idempotency-key': randomUUID() },
          body: JSON.stringify({ journeyId: journey._id.toString(), class: CLASS, passengers: [{ name: 'Racer', age: 30 }] }),
        });
        const json = (await res.json().catch(() => ({}))) as { error?: { code?: string } };
        return `${res.status} ${json.error?.code ?? ''}`.trim();
      } catch {
        return 'NETWORK_ERROR';
      }
    }),
  );
  const ms = Date.now() - started;

  // 5. Results, from the client side AND from the database (the source of truth).
  const tally: Record<string, number> = {};
  for (const r of results) tally[r] = (tally[r] ?? 0) + 1;
  console.table(tally);

  const created = tally['201'] ?? 0;
  const lockedBerths = await BerthModel.countDocuments({ journeyId: journey._id, class: CLASS, status: 'LOCKED' });
  const bookings = await BookingModel.countDocuments({ journeyId: journey._id });
  console.log(`Took ${ms} ms. HTTP 201s: ${created}. Locked berths in DB: ${lockedBerths}. Bookings in DB: ${bookings}.`);

  const pass = created === 1 && lockedBerths === 1 && bookings === 1;
  console.log(pass ? '✅ PASS: exactly one winner, zero double booking.' : '❌ FAIL: expected exactly 1 of each.');
  console.log('Run `npm run seed` to reset the data.');
  process.exitCode = pass ? 0 : 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => disconnectMongo());
