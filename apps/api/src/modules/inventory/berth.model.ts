import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { CLASS_CODES } from '../trains/journey.model';

// LB = lower, MB = middle, UB = upper, SL = side lower, SU = side upper
export const BERTH_TYPES = ['LB', 'MB', 'UB', 'SL', 'SU'] as const;
export const BERTH_STATUS = ['AVAILABLE', 'LOCKED', 'BOOKED'] as const;
export type BerthType = (typeof BERTH_TYPES)[number];
export type BerthStatus = (typeof BERTH_STATUS)[number];

// One document per berth per journey. This is the row we "fight over" at 10:00 AM.
// Keeping each berth as its own document means a lock touches only ONE small document,
// so two users locking different berths never block each other.
const berthSchema = new Schema({
  journeyId: { type: Schema.Types.ObjectId, ref: 'Journey', required: true },
  class: { type: String, enum: CLASS_CODES, required: true },
  coach: { type: String, required: true }, // e.g. "B1"
  berthNo: { type: Number, required: true, min: 1 },
  type: { type: String, enum: BERTH_TYPES, required: true },
  status: { type: String, enum: BERTH_STATUS, default: 'AVAILABLE' },
  // Set only while status is LOCKED: who holds it, and until when.
  lockedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  lockExpiresAt: { type: Date, default: null },
});

// From the brief: find "an AVAILABLE LB in 3A on this journey" fast.
berthSchema.index({ journeyId: 1, class: 1, status: 1, type: 1 });
// Safety: the seed script can never create the same physical berth twice.
berthSchema.index({ journeyId: 1, class: 1, coach: 1, berthNo: 1 }, { unique: true });

export type Berth = InferSchemaType<typeof berthSchema>;
export type BerthDoc = HydratedDocument<Berth>;
export const BerthModel = model('Berth', berthSchema, 'berths');
