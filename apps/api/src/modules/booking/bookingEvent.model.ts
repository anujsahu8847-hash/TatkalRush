import { Schema, model, type InferSchemaType } from 'mongoose';

// Append-only audit log: we INSERT events, we never update or delete them.
// If a user complains "I paid but got no ticket", we replay this log to see exactly what happened.
export const BOOKING_EVENT_TYPES = [
  'BOOKING_CREATED',
  'BERTH_LOCKED',
  'LOCK_EXPIRED',
  'PAYMENT_SUCCESS',
  'PAYMENT_FAILED',
  'BOOKING_CONFIRMED',
  'BOOKING_CANCELLED',
  'REFUND_ISSUED',
  'PROMOTED', // RAC -> CNF or WL -> RAC
] as const;

const bookingEventSchema = new Schema(
  {
    bookingId: { type: Schema.Types.ObjectId, ref: 'Booking', required: true },
    type: { type: String, enum: BOOKING_EVENT_TYPES, required: true },
    data: { type: Schema.Types.Mixed, default: {} }, // free-form details (berthId, amount, ...)
  },
  // Only createdAt: an event never changes, so updatedAt makes no sense.
  { timestamps: { createdAt: true, updatedAt: false } },
);

// "Show me the history of booking X, in order".
bookingEventSchema.index({ bookingId: 1, createdAt: 1 });

// Block accidental edits: any update query on this collection throws.
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne'] as const) {
  bookingEventSchema.pre(op, function () {
    throw new Error('bookingEvents is append-only');
  });
}

export type BookingEvent = InferSchemaType<typeof bookingEventSchema>;
export const BookingEventModel = model('BookingEvent', bookingEventSchema, 'bookingEvents');
