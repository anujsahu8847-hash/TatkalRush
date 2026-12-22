import request from 'supertest';
import { Types } from 'mongoose';
import type { Redis } from 'ioredis';
import { createApp } from '../../app';
import * as redisLib from '../../lib/redis';
import { UserModel } from './user.model';
import { OTP_MAX_TRIES } from './auth.service';

// A tiny in-memory stand-in for Redis with only the commands auth uses (TTLs ignored).
function fakeRedis() {
  const store = new Map<string, string>();
  const api = {
    store,
    async get(k: string) {
      return store.get(k) ?? null;
    },
    async set(k: string, v: string, ...args: string[]) {
      if (args.includes('NX') && store.has(k)) return null;
      store.set(k, v);
      return 'OK';
    },
    async del(k: string) {
      return store.delete(k) ? 1 : 0;
    },
    async incr(k: string) {
      const n = Number(store.get(k) ?? 0) + 1;
      store.set(k, String(n));
      return n;
    },
    async expire() {
      return 1;
    },
    multi() {
      const ops: Array<() => Promise<unknown>> = [];
      const chain = {
        set: (k: string, v: string, ...a: string[]) => (ops.push(() => api.set(k, v, ...a)), chain),
        del: (k: string) => (ops.push(() => api.del(k)), chain),
        exec: async () => Promise.all(ops.map((op) => op())),
      };
      return chain;
    },
  };
  return api;
}

const PHONE = '9876543210';

describe('auth (mock OTP login)', () => {
  let redis: ReturnType<typeof fakeRedis>;
  const app = createApp();
  const userId = new Types.ObjectId();

  beforeEach(() => {
    redis = fakeRedis();
    jest.spyOn(redisLib, 'getRedis').mockReturnValue(redis as unknown as Redis);
    jest
      .spyOn(UserModel, 'findOneAndUpdate')
      .mockResolvedValue({ _id: userId } as never);
  });
  afterEach(() => jest.restoreAllMocks());

  const askOtp = () => request(app).post('/auth/otp/request').send({ phone: PHONE });
  const verify = (otp: string) => request(app).post('/auth/otp/verify').send({ phone: PHONE, otp });

  it('rejects a bad phone number', async () => {
    const res = await request(app).post('/auth/otp/request').send({ phone: '12345' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_PHONE');
  });

  it('full login: request OTP -> verify -> call /auth/me with the token', async () => {
    const { body } = await askOtp();
    expect(body.devOtp).toMatch(/^\d{6}$/);
    expect(redis.store.get(`otp:${PHONE}`)).not.toBe(body.devOtp); // stored hashed, not plain

    const login = await verify(body.devOtp);
    expect(login.status).toBe(200);
    expect(login.body.userId).toBe(userId.toString());

    jest.spyOn(UserModel, 'findById').mockReturnValue({
      lean: async () => ({ phone: PHONE, isVerified: true, createdAt: new Date() }),
    } as never);
    const me = await request(app).get('/auth/me').set('Authorization', `Bearer ${login.body.token}`);
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ id: userId.toString(), phone: PHONE, isVerified: true });
  });

  it('an OTP works only once', async () => {
    const { body } = await askOtp();
    expect((await verify(body.devOtp)).status).toBe(200);
    expect((await verify(body.devOtp)).body.error.code).toBe('OTP_EXPIRED');
  });

  it('blocks a second OTP request during the cooldown', async () => {
    await askOtp();
    const res = await askOtp();
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('OTP_COOLDOWN');
  });

  it(`locks the OTP after ${OTP_MAX_TRIES} wrong tries, even if the right one comes later`, async () => {
    const { body } = await askOtp();
    const wrong = body.devOtp === '000000' ? '111111' : '000000';
    for (let i = 0; i < OTP_MAX_TRIES; i++) expect((await verify(wrong)).status).toBe(401);
    const res = await verify(body.devOtp);
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('OTP_LOCKED');
  });

  it('/auth/me rejects missing or fake tokens', async () => {
    expect((await request(app).get('/auth/me')).body.error.code).toBe('NO_TOKEN');
    const res = await request(app).get('/auth/me').set('Authorization', 'Bearer not.a.jwt');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('BAD_TOKEN');
  });
});
