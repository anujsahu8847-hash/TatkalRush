import { Types } from 'mongoose';
import { HttpError } from '../../lib/httpError';
import { BerthModel } from '../inventory/berth.model';
import { JourneyModel, type Journey } from './journey.model';
import { availabilityFor, availabilityLabel, type Availability } from './availability';

export type ClassView = {
  code: string;
  fare: number;
  tatkalOpenAt: Date;
  isTatkalOpen: boolean; // can you book right now?
  availability: Availability;
  label: string; // e.g. "AVAILABLE 120"
};

export type JourneyView = {
  id: string;
  trainNo: string;
  trainName: string;
  from: string;
  to: string;
  date: string;
  departsAt: Date;
  classes: ClassView[];
};

const STATION_RE = /^[A-Z]{2,5}$/; // station codes like NDLS, MMCT, SBC
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type SearchQuery = { from: string; to: string; date: string };

// Checks the raw query string values and returns clean ones, or throws 400.
export function parseSearchQuery(q: Record<string, unknown>): SearchQuery {
  const from = typeof q.from === 'string' ? q.from.trim().toUpperCase() : '';
  const to = typeof q.to === 'string' ? q.to.trim().toUpperCase() : '';
  const date = typeof q.date === 'string' ? q.date.trim() : '';
  if (!STATION_RE.test(from) || !STATION_RE.test(to)) {
    throw new HttpError(400, 'BAD_STATION', 'from and to must be station codes, e.g. NDLS');
  }
  if (from === to) throw new HttpError(400, 'SAME_STATION', 'from and to must be different');
  // The regex checks the shape; Date.parse + round-trip catches impossible dates like 2026-02-30.
  if (!DATE_RE.test(date) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
    throw new HttpError(400, 'BAD_DATE', 'date must be a real date in YYYY-MM-DD format');
  }
  return { from, to, date };
}

// Counts AVAILABLE berths per (journey, class) in ONE database query for all journeys,
// instead of one query per journey ("N+1 query problem").
// Week 3 replaces this with the Redis counter avail:{journeyId}:{class}; MongoDB stays the fallback.
async function countAvailable(journeyIds: Types.ObjectId[]): Promise<Map<string, number>> {
  const rows: Array<{ _id: { journeyId: Types.ObjectId; class: string }; count: number }> =
    await BerthModel.aggregate([
      { $match: { journeyId: { $in: journeyIds }, status: 'AVAILABLE' } },
      { $group: { _id: { journeyId: '$journeyId', class: '$class' }, count: { $sum: 1 } } },
    ]);
  return new Map(rows.map((r) => [`${r._id.journeyId.toString()}:${r._id.class}`, r.count]));
}

type JourneyRow = Journey & { _id: Types.ObjectId };

function toView(j: JourneyRow, counts: Map<string, number>, now: Date): JourneyView {
  const id = j._id.toString();
  return {
    id,
    trainNo: j.trainNo,
    trainName: j.trainName,
    from: j.from,
    to: j.to,
    date: j.date,
    departsAt: j.departsAt,
    classes: j.classes.map((c) => {
      const availability = availabilityFor({
        availableBerths: counts.get(`${id}:${c.code}`) ?? 0,
        racLimit: c.racLimit,
        racUsed: c.racUsed,
        wlLimit: c.wlLimit,
        wlCounter: c.wlCounter,
      });
      return {
        code: c.code,
        fare: c.fare,
        tatkalOpenAt: c.tatkalOpenAt,
        // Open from the Tatkal time until the train leaves. Uses SERVER time, never the client's clock.
        isTatkalOpen: now >= c.tatkalOpenAt && now < j.departsAt,
        availability,
        label: availabilityLabel(availability),
      };
    }),
  };
}

// `now` is a parameter so tests can pretend it's any time of day.
export async function searchJourneys(q: SearchQuery, now: Date = new Date()): Promise<JourneyView[]> {
  // lean() = plain JS objects instead of full Mongoose documents: faster, and we only read.
  const journeys = (await JourneyModel.find({ from: q.from, to: q.to, date: q.date })
    .sort({ departsAt: 1 })
    .lean()) as JourneyRow[];
  if (journeys.length === 0) return [];
  const counts = await countAvailable(journeys.map((j) => j._id));
  return journeys.map((j) => toView(j, counts, now));
}

export async function getJourney(journeyId: string, now: Date = new Date()): Promise<JourneyView> {
  // Without this check, a bad id like "abc" makes Mongoose throw a CastError -> 500 instead of 404.
  if (!Types.ObjectId.isValid(journeyId)) throw new HttpError(404, 'JOURNEY_NOT_FOUND', 'Journey not found');
  const journey = (await JourneyModel.findById(journeyId).lean()) as JourneyRow | null;
  if (!journey) throw new HttpError(404, 'JOURNEY_NOT_FOUND', 'Journey not found');
  const counts = await countAvailable([journey._id]);
  return toView(journey, counts, now);
}
