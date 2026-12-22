import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { CLASS_CODES } from '../trains/journey.model';
import { BERTH_TYPES } from '../inventory/berth.model';

export const BOOKING_STATUS = ['PENDING_PAYMENT', 'CONFIRMED', 'EXPIRED', 'CANCELLED'] as const;
export const SEAT_STATUS = ['CNF', 'RAC', 'WL'] as const;
export type BookingStatus = (typeof BOOKING_STATUS)[number];
export type SeatStatus = (typeof SEAT_STATUS)[number];

const passengerSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 50 },
  age: { type: Number, required: true, min: 1, max: 125 },
  pref: { type: String, enum: [...BERTH_TYPES, null], default: null }, // berth preference
  // Filled in by allocation. CNF -> berthId set. RAC -> racNo set. WL -> wlNo set.
  berthId: { type: Schema.Types.ObjectId, ref: 'Berth', default: null },
  seatStatus: { type: String, enum: SEAT_STATUS, default: null },
  racNo: { type: Number, default: null },
  wlNo: { type: Number, default: null },
});

const bookingSchema = new Schema(
  {
    pnr: { type: String, required: true, unique: true }, // 10-digit PNR shown to the user
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    journeyId: { type: Schema.Types.ObjectId, ref: 'Journey', required: true },
    class: { type: String, enum: CLASS_CODES, required: true },
    status: { type: String, enum: BOOKING_STATUS, default: 'PENDING_PAYMENT' },
    passengers: {
      type: [passengerSchema],
      required: true,
      validate: {
        validator: (p: unknown[]) => p.length >= 1 && p.length <= 4, // Tatkal max is 4 per PNR
        message: 'A booking must have 1 to 4 passengers',
      },
    },
    amount: { type: Number, required: true, min: 0 },
    expiresAt: { type: Date, required: true }, // pay before this, or the booking EXPIRES
    // Unique: if the client retries the same request (same key), we must NOT create a 2nd booking.
    idempotencyKey: { type: String, required: true, unique: true },
  },
  { timestamps: true },
);

// "My bookings" page.
bookingSchema.index({ userId: 1, createdAt: -1 });
// Anti-bot rule "one active booking per user", enforced by the DATABASE: a partial unique index
// only covers documents matching the filter, so a user can have many old bookings but only ONE unpaid.
// A check in code alone ("does an unpaid booking exist?") has a race: two parallel requests both see "no".
bookingSchema.index({ userId: 1 }, { unique: true, partialFilterExpression: { status: 'PENDING_PAYMENT' } });
// Sweeper job: "find PENDING_PAYMENT bookings whose expiresAt has passed".
bookingSchema.index({ status: 1, expiresAt: 1 });

export type Booking = InferSchemaType<typeof bookingSchema>;
export type BookingDoc = HydratedDocument<Booking>;
export const BookingModel = model('Booking', bookingSchema, 'bookings');
