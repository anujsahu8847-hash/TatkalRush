// Fills the LOCAL database with fake data: users, journeys and berths.
// It first DELETES existing data, so running it twice gives the same clean state.
// Run from the repo root:  npm run seed
import type { Model } from 'mongoose';
import { config } from '../apps/api/src/lib/config';
import { logger } from '../apps/api/src/lib/logger';
import { connectMongo, disconnectMongo } from '../apps/api/src/lib/mongo';
import { addDays, istDateString, istDateTime } from '../apps/api/src/lib/time';
import { UserModel } from '../apps/api/src/modules/auth/user.model';
import { JourneyModel, type ClassCode } from '../apps/api/src/modules/trains/journey.model';
import { BerthModel } from '../apps/api/src/modules/inventory/berth.model';
import { buildClassBerths } from '../apps/api/src/modules/inventory/berthLayout';
import { BookingModel } from '../apps/api/src/modules/booking/booking.model';
import { BookingEventModel } from '../apps/api/src/modules/booking/bookingEvent.model';

// ---- Fake data (all made up; not real IRCTC data) ----

const TRAINS = [
  { trainNo: '12901', trainName: 'Capital Express', from: 'NDLS', to: 'MMCT', departs: '16:30', classes: ['SL', '3A', '2A', '1A'] },
  { trainNo: '12421', trainName: 'Eastern Superfast', from: 'NDLS', to: 'HWH', departs: '17:00', classes: ['SL', '3A', '2A'] },
  { trainNo: '12611', trainName: 'Deccan Express', from: 'MMCT', to: 'SBC', departs: '20:00', classes: ['SL', '3A', '2A'] },
  { trainNo: '12655', trainName: 'Southern Mail', from: 'SBC', to: 'MAS', departs: '06:00', classes: ['SL', '3A'] },
] as const;

// Per class: Tatkal opening time (day before departure), fare, how many coaches, RAC and WL limits.
// Real rule: AC classes open at 10:00, non-AC (SL) at 11:00.
const CLASS_SETTINGS: Record<ClassCode, { opensAt: string; fare: number; coaches: number; racLimit: number; wlLimit: number }> = {
  SL: { opensAt: '11:00', fare: 550, coaches: 2, racLimit: 18, wlLimit: 100 },
  '3A': { opensAt: '10:00', fare: 1450, coaches: 2, racLimit: 12, wlLimit: 100 },
  '2A': { opensAt: '10:00', fare: 2100, coaches: 1, racLimit: 6, wlLimit: 50 },
  '1A': { opensAt: '10:00', fare: 3800, coaches: 1, racLimit: 0, wlLimit: 20 },
};

const JOURNEY_DAYS_AHEAD = [1, 2]; // journeys for tomorrow and the day after (in IST)
const TEST_USER_COUNT = 5; // phones 9000000001 ... 9000000005

// -------------------------------------------------------

async function seed() {
  // Safety: this script deletes data. Never allow it near a production database.
  if (config.nodeEnv === 'production') throw new Error('Refusing to seed in production');

  await connectMongo();

  // 1. Clean slate (order doesn't matter: there are no foreign-key constraints in MongoDB).
  // Typed as a plain list of models: the five models have different types, TS can't merge them itself.
  const models: Model<any>[] = [UserModel, JourneyModel, BerthModel, BookingModel, BookingEventModel];
  await Promise.all(models.map((m) => m.deleteMany({})));
  // 2. Make sure every index from the schemas really exists (unique ones included) before inserting.
  await Promise.all(models.map((m) => m.syncIndexes()));

  // 3. Users: verified, and created 30 days ago so they pass the "account age" rule later.
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const users = Array.from({ length: TEST_USER_COUNT }, (_, i) => ({
    phone: `90000000${String(i + 1).padStart(2, '0')}`,
    isVerified: true,
    createdAt: thirtyDaysAgo,
    updatedAt: thirtyDaysAgo,
  }));
  // timestamps: false -> keep OUR createdAt instead of Mongoose setting it to "now".
  await UserModel.insertMany(users, { timestamps: false });

  // 4. Journeys + berths.
  let berthCount = 0;
  for (const daysAhead of JOURNEY_DAYS_AHEAD) {
    const date = istDateString(daysAhead);
    const dayBefore = addDays(date, -1);

    for (const train of TRAINS) {
      const journey = await JourneyModel.create({
        trainNo: train.trainNo,
        trainName: train.trainName,
        from: train.from,
        to: train.to,
        date,
        departsAt: istDateTime(date, train.departs),
        classes: train.classes.map((code) => {
          const s = CLASS_SETTINGS[code];
          return { code, tatkalOpenAt: istDateTime(dayBefore, s.opensAt), fare: s.fare, racLimit: s.racLimit, wlLimit: s.wlLimit };
        }),
      });

      const berths = train.classes.flatMap((code) =>
        buildClassBerths(code, CLASS_SETTINGS[code].coaches).map((b) => ({ ...b, journeyId: journey._id })),
      );
      // insertMany = one round-trip for all berths, much faster than one create() per berth.
      await BerthModel.insertMany(berths);
      berthCount += berths.length;
    }
  }

  logger.info(
    { users: TEST_USER_COUNT, journeys: JOURNEY_DAYS_AHEAD.length * TRAINS.length, berths: berthCount },
    'Seed complete',
  );
}

seed()
  .catch((err) => {
    logger.fatal({ err }, 'Seed failed');
    process.exitCode = 1;
  })
  .finally(() => disconnectMongo());
