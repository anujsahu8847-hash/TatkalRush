import { randomInt } from 'node:crypto';

// 10-digit PNR, never starting with 0. Random (not 1, 2, 3...) so nobody can guess other people's PNRs.
// 9 billion possible values; the unique index on bookings.pnr catches the (tiny) chance of a repeat.
export function generatePnr(): string {
  return String(randomInt(1_000_000_000, 10_000_000_000));
}
