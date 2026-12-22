import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../../lib/config';
import { HttpError } from '../../lib/httpError';
import { logger } from '../../lib/logger';
import { getRedis } from '../../lib/redis';
import { UserModel } from './user.model';

export const OTP_TTL_SEC = 5 * 60; // an OTP is valid for 5 minutes
export const OTP_COOLDOWN_SEC = 30; // wait 30 s before asking for a new OTP
export const OTP_MAX_TRIES = 5; // after 5 wrong guesses the OTP is dead

// Redis keys for login (added to brief section 8 in docs/decisions.md).
const keys = {
  otp: (phone: string) => `otp:${phone}`, // hash of the current OTP
  tries: (phone: string) => `otp:tries:${phone}`, // wrong guesses so far
  cooldown: (phone: string) => `otp:cooldown:${phone}`, // exists = "asked too recently"
};

const PHONE_RE = /^[6-9]\d{9}$/; // same rule as the User model
const OTP_RE = /^\d{6}$/;

// We store a HASH of the OTP, never the OTP itself (like passwords): if Redis leaks, the codes don't.
const hashOtp = (phone: string, otp: string) =>
  createHash('sha256').update(`${phone}:${otp}:${config.jwtSecret}`).digest('hex');

export function assertPhone(phone: unknown): asserts phone is string {
  if (typeof phone !== 'string' || !PHONE_RE.test(phone)) {
    throw new HttpError(400, 'BAD_PHONE', 'Phone must be a 10-digit Indian mobile number');
  }
}

export async function requestOtp(phone: string): Promise<{ expiresInSec: number; devOtp?: string }> {
  const redis = getRedis();

  // SET NX = "only set if it doesn't exist". One atomic command, so two fast clicks can't both pass.
  const allowed = await redis.set(keys.cooldown(phone), '1', 'EX', OTP_COOLDOWN_SEC, 'NX');
  if (!allowed) {
    throw new HttpError(429, 'OTP_COOLDOWN', `Wait ${OTP_COOLDOWN_SEC} seconds before asking for a new OTP`);
  }

  // randomInt comes from a secure random source. Math.random() is guessable, so never use it for codes.
  const otp = randomInt(0, 1_000_000).toString().padStart(6, '0');

  // A new OTP replaces the old one and resets the wrong-guess counter.
  await redis
    .multi()
    .set(keys.otp(phone), hashOtp(phone, otp), 'EX', OTP_TTL_SEC)
    .del(keys.tries(phone))
    .exec();

  // MOCK SMS: a real app would call an SMS provider here. We only log it.
  logger.info({ phone, otp }, 'Mock SMS: OTP sent');

  // Returning the OTP makes testing easy. Never do this in production.
  return config.nodeEnv === 'production' ? { expiresInSec: OTP_TTL_SEC } : { expiresInSec: OTP_TTL_SEC, devOtp: otp };
}

export async function verifyOtp(phone: string, otp: unknown): Promise<{ token: string; userId: string }> {
  if (typeof otp !== 'string' || !OTP_RE.test(otp)) {
    throw new HttpError(400, 'BAD_OTP', 'OTP must be 6 digits');
  }
  const redis = getRedis();

  const tries = Number((await redis.get(keys.tries(phone))) ?? 0);
  if (tries >= OTP_MAX_TRIES) {
    throw new HttpError(429, 'OTP_LOCKED', 'Too many wrong tries. Ask for a new OTP.');
  }

  const stored = await redis.get(keys.otp(phone));
  if (!stored) throw new HttpError(400, 'OTP_EXPIRED', 'OTP expired or was never requested');

  // timingSafeEqual takes the same time whether 1 or 64 characters match,
  // so an attacker can't guess the hash bit by bit by measuring response time.
  const ok = timingSafeEqual(Buffer.from(stored), Buffer.from(hashOtp(phone, otp)));
  if (!ok) {
    const n = await redis.incr(keys.tries(phone));
    if (n === 1) await redis.expire(keys.tries(phone), OTP_TTL_SEC);
    throw new HttpError(401, 'WRONG_OTP', `Wrong OTP. ${Math.max(OTP_MAX_TRIES - n, 0)} tries left.`);
  }

  // One-time use: DEL returns how many keys it deleted. If two requests arrive with the same correct
  // OTP at the same moment, only one of them gets 1 back; the other one loses the race.
  const deleted = await redis.del(keys.otp(phone));
  if (deleted !== 1) throw new HttpError(400, 'OTP_EXPIRED', 'OTP was already used');
  await redis.del(keys.tries(phone));

  // "Upsert" = update if it exists, insert if not. First login creates the account.
  // $setOnInsert only applies when a new document is created.
  const user = await UserModel.findOneAndUpdate(
    { phone },
    { $set: { isVerified: true }, $setOnInsert: { phone } },
    { upsert: true, returnDocument: 'after' },
  );
  if (!user) throw new Error('Upsert returned no user'); // can't happen with upsert, keeps TypeScript happy

  const userId = user._id.toString();
  // JWT = signed token. The server can check it later without a database lookup.
  // "sub" (subject) is the standard field for "who this token belongs to".
  const token = jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: config.jwtExpiresInSec });
  return { token, userId };
}

// Returns the userId inside a valid token, or throws 401.
export function verifyToken(token: string): string {
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    if (typeof payload === 'string' || typeof payload.sub !== 'string') throw new Error('bad payload');
    return payload.sub;
  } catch {
    throw new HttpError(401, 'BAD_TOKEN', 'Login token is invalid or expired');
  }
}

export async function getMe(userId: string) {
  const user = await UserModel.findById(userId).lean();
  if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');
  return { id: userId, phone: user.phone, isVerified: user.isVerified, createdAt: user.createdAt };
}
