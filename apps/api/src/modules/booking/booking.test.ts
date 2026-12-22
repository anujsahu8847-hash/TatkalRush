import request from 'supertest';
import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import { createApp } from '../../app';
import { config } from '../../lib/config';
import { JourneyModel } from '../trains/journey.model';
import { BookingModel } from './booking.model';

// Unit tests: everything BEFORE the transaction (auth, input checks, Tatkal timing, retries).
// The transaction + berth locking is tested against a real MongoDB in berthLock.db.test.ts.

const app = createApp();
const userId = new Types.ObjectId();
const token = jwt.sign({ sub: userId.toString() }, config.jwtSecret);
const journeyId = new Types.ObjectId();
const lean = (v: unknown) => ({ lean: async () => v });

const body = { journeyId: journeyId.toString(), class: '3A', passengers: [{ name: 'Asha', age: 30, pref: 'LB' }] };
const post = (b: unknown = body, key: string | null = 'key-12345678') => {
  const r = request(app).post('/bookings').set('Authorization', `Bearer ${token}`);
  return (key ? r.set('Idempotency-Key', key) : r).send(b as object);
};

const journey = (tatkalOpenAt: Date) => ({
  _id: journeyId,
  departsAt: new Date(Date.now() + 86_400_000),
  classes: [{ code: '3A', fare: 1450, tatkalOpenAt, racLimit: 12, racUsed: 0, wlLimit: 100, wlCounter: 0 }],
});

describe('POST /bookings (before the transaction)', () => {
  beforeEach(() => {
    jest.spyOn(BookingModel, 'findOne').mockReturnValue(lean(null) as never); // no earlier request with this key
  });
  afterEach(() => jest.restoreAllMocks());

  it('needs login', async () => {
    expect((await request(app).post('/bookings').send(body)).status).toBe(401);
  });

  it('needs an Idempotency-Key header', async () => {
    const res = await post(body, null);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_IDEMPOTENCY_KEY');
  });

  it('rejects bad passengers', async () => {
    const five = Array.from({ length: 5 }, () => ({ name: 'X', age: 20 }));
    for (const passengers of [[], five, [{ name: '', age: 20 }], [{ name: 'A', age: 0 }], [{ name: 'A', age: 20, pref: 'XX' }]]) {
      expect((await post({ ...body, passengers })).status).toBe(400);
    }
  });

  it('404 when the journey does not exist', async () => {
    jest.spyOn(JourneyModel, 'findById').mockReturnValue(lean(null) as never);
    expect((await post()).body.error.code).toBe('JOURNEY_NOT_FOUND');
  });

  it('403 before Tatkal opens (server time decides)', async () => {
    jest.spyOn(JourneyModel, 'findById').mockReturnValue(lean(journey(new Date(Date.now() + 3_600_000))) as never);
    const res = await post();
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('TATKAL_NOT_OPEN');
  });

  it('409 when the user already has an unpaid booking', async () => {
    jest.spyOn(JourneyModel, 'findById').mockReturnValue(lean(journey(new Date(0))) as never);
    jest.spyOn(BookingModel, 'exists').mockResolvedValue({ _id: new Types.ObjectId() } as never);
    expect((await post()).body.error.code).toBe('ACTIVE_BOOKING_EXISTS');
  });

  it('a retry with the same Idempotency-Key returns the first booking (200), no new booking', async () => {
    const existing = {
      _id: new Types.ObjectId(), pnr: '1234567890', userId, journeyId, class: '3A', status: 'PENDING_PAYMENT',
      amount: 1450, expiresAt: new Date(), passengers: [{ name: 'Asha', age: 30, seatStatus: 'CNF', berthId: null }],
    };
    jest.spyOn(BookingModel, 'findOne').mockReturnValue(lean(existing) as never);
    const findJourney = jest.spyOn(JourneyModel, 'findById');

    const res = await post();
    expect(res.status).toBe(200);
    expect(res.body.pnr).toBe('1234567890');
    expect(findJourney).not.toHaveBeenCalled(); // stopped before doing any booking work
  });

  it("can't reuse someone else's Idempotency-Key", async () => {
    jest.spyOn(BookingModel, 'findOne').mockReturnValue(lean({ userId: new Types.ObjectId() }) as never);
    expect((await post()).body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });
});
