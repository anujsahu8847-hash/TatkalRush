import { Types, Error as MongooseError, type Document } from 'mongoose';
import { UserModel } from './auth/user.model';
import { BerthModel } from './inventory/berth.model';
import { BookingModel } from './booking/booking.model';

// Runs the schema rules in memory (no database needed).
// Returns the names of the fields that failed, e.g. ['phone'].
async function invalidFields(doc: Document): Promise<string[]> {
  try {
    await doc.validate();
    return [];
  } catch (err) {
    if (err instanceof MongooseError.ValidationError) return Object.keys(err.errors);
    throw err;
  }
}

describe('models', () => {
  it('user: rejects an invalid phone number', async () => {
    expect(await invalidFields(new UserModel({ phone: '12345' }))).toContain('phone');
    expect(await invalidFields(new UserModel({ phone: '9876543210' }))).toEqual([]);
  });

  it('berth: starts AVAILABLE and rejects unknown status', async () => {
    const base = { journeyId: new Types.ObjectId(), class: '3A', coach: 'B1', berthNo: 1, type: 'LB' };
    expect(new BerthModel(base).status).toBe('AVAILABLE');
    expect(await invalidFields(new BerthModel({ ...base, status: 'SOLD' }))).toContain('status');
  });

  it('booking: allows 1-4 passengers only', async () => {
    const make = (n: number) =>
      new BookingModel({
        pnr: '1234567890',
        userId: new Types.ObjectId(),
        journeyId: new Types.ObjectId(),
        class: '3A',
        amount: 1000,
        expiresAt: new Date(),
        idempotencyKey: 'k1',
        passengers: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, age: 30 })),
      });
    expect(await invalidFields(make(0))).toContain('passengers');
    expect(await invalidFields(make(5))).toContain('passengers');
    expect(await invalidFields(make(4))).toEqual([]);
  });
});
