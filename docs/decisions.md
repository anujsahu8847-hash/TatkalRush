# Design decisions

Short notes on *why* we chose something. Add one entry per important decision.

## Week 0
- **npm workspaces** for the monorepo: built into npm, no extra tool to install.
- **MongoDB as a 1-node replica set** in Docker: transactions only work on a replica set.
  `directConnection=true` in the URI lets the API (running outside Docker) connect to it.
- **`createApp()` separate from `server.ts`**: tests can call the app without opening a port or connecting to databases.
- **`/health` returns 503 when Mongo or Redis is down**: Nginx (Week 3) can then stop sending traffic to a broken instance.

## Week 1 – Models
- **One document per berth** (not an array of berths inside the journey): locking a berth changes one small
  document, so users fighting over *different* berths never block each other, and a conditional update
  `{ _id, status: "AVAILABLE" }` works as an atomic "compare-and-set".
- **Journey has extra fields** `trainName`, `from`, `to`, `departsAt` (not in brief section 7): search needs them.
- **`journey.date` is a "YYYY-MM-DD" string**, not a Date: a Date is a moment in UTC, so 2026-12-22 00:00 IST
  would be stored as 21 Dec 18:30 UTC. A plain string can't shift to the wrong day.
- **RAC/WL counters live inside the journey's class entry**, so one atomic `$inc` with a limit check can hand out
  RAC/WL numbers without a race.
- **Unique index on `bookings.idempotencyKey`**: the database itself rejects a duplicate booking from a retried request.
- **Unique index on `(journeyId, class, coach, berthNo)`**: re-running the seed can never create the same berth twice.
- **bookingEvents is append-only**: Mongoose `pre` hooks throw on any update query.
- **`payments` model is left for Week 2**, together with the mock gateway.

## Week 1 – Seed script
- **Seed wipes and refills** (users, journeys, berths, bookings, bookingEvents): running it twice gives the same
  clean state. It refuses to run when `NODE_ENV=production`.
- **Berth types come from the real coach pattern** (`berthLayout.ts`), e.g. SL/3A bay = LB MB UB LB MB UB SL SU.
  Kept in the inventory module, not in the script, because the app needs it too (UI, berth preference).
- **All dates computed in IST** (`lib/time.ts`), never from the server's timezone: servers usually run in UTC.
- **Tatkal opening**: day before departure, AC classes 10:00 IST, SL 11:00 IST (the real rule).
- **Whole coaches are treated as Tatkal quota** to keep the simulation simple (real trains split quotas).
- **`insertMany` for berths**: ~300 berths per journey in one database round-trip instead of 300.
- **Seed users are 30 days old** (`insertMany(..., { timestamps: false })`) so they pass the account-age rule later.

## Week 1 – Mock OTP login (auth module)
- **Extra Redis keys** (not in brief section 8): `otp:{phone}` (OTP hash, TTL 5 min), `otp:tries:{phone}`
  (wrong guesses, max 5), `otp:cooldown:{phone}` (SET NX, 30 s between OTP requests).
- **OTP stored as a SHA-256 hash**, compared with `timingSafeEqual`: a Redis leak doesn't reveal codes,
  and response time doesn't leak how close a guess was.
- **One-time OTP via `DEL` return value**: only the request whose `DEL` returns 1 logs in, so two parallel
  verifies with the same code can't both succeed.
- **Mock SMS**: OTP is logged and returned as `devOtp` outside production. No real SMS provider.
- **First successful login creates the user** (upsert on the unique `phone` index), `isVerified: true`.
- **Stateless JWT** (`sub` = userId, 1 h): any of the 3 API instances can check it without a DB or Redis lookup.
  Trade-off: a token can't be revoked before it expires (acceptable for a 1 h token in a demo).
- **`HttpError` + one error-handler middleware**: services throw `HttpError(status, code, msg)`; every
  error reaches the client as `{ error: { code, message } }`.

## Week 1 – Search (trains module)
- **`GET /trains/search?from&to&date`** and **`GET /trains/journeys/:id`** are public (no login), like the real site.
- **Availability counted with one aggregation** (`$match` AVAILABLE + `$group` by journey+class) for all
  journeys at once, avoiding the N+1 query problem. Week 3 swaps this for the Redis `avail:` counter.
- **Availability rule is a pure function** (`availability.ts`): AVAILABLE → RAC → WL → REGRET.
- **`isTatkalOpen` uses server time**, never the client's clock (clients can fake their clock).
- **Malformed journey id → 404**, not a 500 from Mongoose's CastError.

## Week 1 – Booking, lock expiry, race test, basic UI
- **Booking = one MongoDB transaction**: lock berths + insert booking + insert `BOOKING_CREATED` event.
  Any failure (e.g. 3 passengers but 2 berths) rolls back everything. `withTransaction` also retries
  write conflicts, so the callback must be safe to run twice.
- **`lockBerths` / `releaseBerths` live in `berthLock.ts`** (written by Claude on the owner's explicit
  request, overriding brief rule 5 for these two functions only). `berthLock.db.test.ts` is their spec,
  against a real MongoDB (`npm run test:db -w apps/api`).
- **Lock = `findOneAndUpdate` with `status: 'AVAILABLE'` in the filter** (atomic compare-and-set), one passenger
  at a time inside the transaction; preferred berth type first, then any. Known hot spot: every request
  targets the same "first" free berth, so losers hit write conflicts and retry. Week 3's Redis `SPOP`
  pool spreads requests over different berths.
- **`releaseBerths` only frees berths still `LOCKED` by the same user**, so it can never free a berth
  someone else has locked since.
- **`test:db` runs Jest with `--experimental-vm-modules`**: MongoDB driver 7 uses dynamic `import()`; inside
  Jest without the flag it silently sends an empty handshake and the server rejects the connection.
- **Measured (local, Docker):** 1,000 parallel requests for the last berth → 1 × 201, 999 × 409, 1 booking,
  1 locked berth, 541 ms. Unpaid booking expired 20 s later (with `LOCK_TTL_SEC=20`) and the berth returned to AVAILABLE.
- **Idempotency-Key header is required** on `POST /bookings`. Retry with the same key returns the first
  booking (200). Two copies racing: the unique index rejects the second, which then returns the winner's booking.
  Same key from a different user: 409.
- **One unpaid booking per user** = partial unique index `{ userId }` where `status: PENDING_PAYMENT`.
  The code check before it only gives a friendlier error; the index is the real guard against parallel requests.
- **Week 1: no berths → 409 NO_BERTHS.** RAC/WL allocation is Week 2.
- **Lock expiry = BullMQ delayed job (exact) + sweeper every 30 s (safety net)**, in a separate worker process
  (`npm run worker`). `expireBooking` only acts while `status: PENDING_PAYMENT` and `expiresAt <= now`,
  so running it twice (job + sweeper) is harmless. Scheduling failure doesn't fail the booking: the sweeper finds it in MongoDB.
- **Job scheduler via `upsertJobScheduler`**: restarting or running several workers still gives one sweep per 30 s.
- **PNR is random 10 digits** (not sequential) so PNRs can't be guessed; unique index catches clashes.
- **Same 404 for "no such PNR" and "not your PNR"**: doesn't reveal which PNRs exist.
- **Race test (`npm run race-test`)** signs JWTs directly (skips OTP) for 1,000 test users; checks both HTTP
  results and the database (exactly 1 booking, 1 locked berth).
- **Web UI: React + Vite + Tailwind**, no router yet. Vite proxies `/api` to the API, so no CORS setup is needed.
  The UI makes one Idempotency-Key per booking form, so a double-click can't create two bookings.
