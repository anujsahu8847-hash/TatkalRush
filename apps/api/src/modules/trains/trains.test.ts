import request from 'supertest';
import { Types } from 'mongoose';
import { createApp } from '../../app';
import { BerthModel } from '../inventory/berth.model';
import { JourneyModel } from './journey.model';

const app = createApp();
const journeyId = new Types.ObjectId();
const journey = {
  _id: journeyId,
  trainNo: '12901',
  trainName: 'Capital Express',
  from: 'NDLS',
  to: 'MMCT',
  date: '2027-01-10',
  departsAt: new Date('2027-01-10T11:00:00Z'),
  classes: [
    // tatkalOpenAt in the past -> open now
    { code: '3A', fare: 1450, tatkalOpenAt: new Date('2020-01-01'), racLimit: 12, racUsed: 0, wlLimit: 100, wlCounter: 0 },
    // tatkalOpenAt far in the future -> not open yet
    { code: 'SL', fare: 550, tatkalOpenAt: new Date('2027-01-09T05:30:00Z'), racLimit: 18, racUsed: 4, wlLimit: 100, wlCounter: 0 },
  ],
};

// Fakes the Mongoose chain JourneyModel.find(...).sort(...).lean()
const chain = (result: unknown) => ({ sort: () => ({ lean: async () => result }), lean: async () => result });

describe('trains search', () => {
  afterEach(() => jest.restoreAllMocks());

  it('rejects bad input with 400', async () => {
    const bad = [
      '/trains/search?from=NDLS&to=NDLS&date=2027-01-10', // same station
      '/trains/search?from=N&to=MMCT&date=2027-01-10', // bad code
      '/trains/search?from=NDLS&to=MMCT&date=2027-02-30', // impossible date
      '/trains/search?from=NDLS&to=MMCT', // missing date
    ];
    for (const url of bad) expect((await request(app).get(url)).status).toBe(400);
  });

  it('returns journeys with availability per class', async () => {
    jest.spyOn(JourneyModel, 'find').mockReturnValue(chain([journey]) as never);
    // Only 3A has free berths; SL has none -> falls to RAC.
    jest.spyOn(BerthModel, 'aggregate').mockResolvedValue([{ _id: { journeyId, class: '3A' }, count: 120 }]);

    const res = await request(app).get('/trains/search?from=ndls&to=mmct&date=2027-01-10');

    expect(res.status).toBe(200);
    expect(res.body.query).toEqual({ from: 'NDLS', to: 'MMCT', date: '2027-01-10' }); // lower-case accepted
    const [j] = res.body.journeys;
    expect(j).toMatchObject({ id: journeyId.toString(), trainNo: '12901' });
    expect(j.classes[0]).toMatchObject({ code: '3A', label: 'AVAILABLE 120', isTatkalOpen: true });
    expect(j.classes[1]).toMatchObject({ code: 'SL', label: 'RAC 5', isTatkalOpen: false });
  });

  it('returns an empty list (not an error) when no trains match', async () => {
    jest.spyOn(JourneyModel, 'find').mockReturnValue(chain([]) as never);
    const res = await request(app).get('/trains/search?from=SBC&to=NDLS&date=2027-01-10');
    expect(res.status).toBe(200);
    expect(res.body.journeys).toEqual([]);
  });

  it('GET /trains/journeys/:id returns 404 for unknown or malformed ids', async () => {
    jest.spyOn(JourneyModel, 'findById').mockReturnValue(chain(null) as never);
    expect((await request(app).get(`/trains/journeys/${new Types.ObjectId()}`)).status).toBe(404);
    expect((await request(app).get('/trains/journeys/not-an-id')).status).toBe(404);
  });
});
