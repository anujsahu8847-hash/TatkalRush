import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

export const CLASS_CODES = ['SL', '3A', '2A', '1A'] as const;
export type ClassCode = (typeof CLASS_CODES)[number];

// Settings for one class (e.g. 3A) on one journey. Embedded inside the journey,
// because it's small and always read together with the journey.
const journeyClassSchema = new Schema(
  {
    code: { type: String, enum: CLASS_CODES, required: true },
    tatkalOpenAt: { type: Date, required: true }, // e.g. 10:00 AM the day before
    fare: { type: Number, required: true, min: 0 }, // per passenger, in rupees
    racLimit: { type: Number, required: true, min: 0 }, // max RAC passengers
    wlLimit: { type: Number, required: true, min: 0 }, // max waitlist number
    racUsed: { type: Number, default: 0, min: 0 }, // RAC slots given out so far
    wlCounter: { type: Number, default: 0, min: 0 }, // last WL number handed out
  },
  { _id: false },
);

// One train on one date = one journey.
const journeySchema = new Schema(
  {
    trainNo: { type: String, required: true, match: /^\d{5}$/ },
    // Extra fields (not in the brief's data model) so search can work. See docs/decisions.md.
    trainName: { type: String, required: true },
    from: { type: String, required: true, uppercase: true }, // station code, e.g. NDLS
    to: { type: String, required: true, uppercase: true },
    departsAt: { type: Date, required: true },
    // Stored as "YYYY-MM-DD" text, not a Date, so timezones can never shift it to another day.
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    classes: { type: [journeyClassSchema], required: true },
  },
  { timestamps: true },
);

// A train can run only once per date.
journeySchema.index({ trainNo: 1, date: 1 }, { unique: true });
// Search query: "trains from X to Y on date D".
journeySchema.index({ from: 1, to: 1, date: 1 });

export type Journey = InferSchemaType<typeof journeySchema>;
export type JourneyDoc = HydratedDocument<Journey>;
export const JourneyModel = model('Journey', journeySchema, 'journeys');
