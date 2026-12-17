import request from 'supertest';
import { createApp } from '../../app';
import * as mongo from '../../lib/mongo';
import * as redis from '../../lib/redis';

describe('GET /health', () => {
  afterEach(() => jest.restoreAllMocks());

  it('returns 200 when Mongo and Redis are up', async () => {
    jest.spyOn(mongo, 'isMongoUp').mockReturnValue(true);
    jest.spyOn(redis, 'isRedisUp').mockResolvedValue(true);

    const res = await request(createApp()).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', mongo: 'up', redis: 'up' });
  });

  it('returns 503 when a dependency is down', async () => {
    jest.spyOn(mongo, 'isMongoUp').mockReturnValue(true);
    jest.spyOn(redis, 'isRedisUp').mockResolvedValue(false);

    const res = await request(createApp()).get('/health');

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'degraded', redis: 'down' });
  });
});
