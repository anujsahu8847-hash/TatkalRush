# TatkalRush – Project Brief

> Read this file before working on the project. It explains the problem, the design and the build plan.

## 1. What is this project?
TatkalRush is a train ticket booking system built specifically for the **Tatkal opening rush** (10:00 AM), when thousands of users try to book a few seats at the same second.

It is **not** a full IRCTC clone. It focuses only on the hard engineering problems of the rush.
All data (trains, users, payments) is **simulated**. No real IRCTC, no real Aadhaar, no real money.

## 2. The problem
When Tatkal opens:
- A huge traffic spike hits the system within seconds
- Many users race for the same berth (risk of double booking)
- Payments can be duplicated or lost
- Bots grab tickets before real users
- Users lock seats but never pay, blocking others
- Cancelled seats must go to waitlisted passengers in the correct order

## 3. Goals
1. Survive 10,000 users arriving at the same second
2. **Zero** double-booked berths
3. Fair first-come access through a virtual waiting room
4. Safe payments: **zero** duplicate charges
5. Block bots and abusive traffic
6. Correct CNF / RAC / WL logic with auto-promotion on cancellation
7. Prove everything with load tests and failure (chaos) tests

## 4. Tech stack
- Backend: Node.js + Express + **TypeScript**
- Database: **MongoDB (replica set – needed for transactions)** + Mongoose
- Redis: waiting queue, seat pool, rate limiting, cache, Socket.io adapter
- BullMQ: background jobs (lock expiry, payment processing, waitlist promotion)
- Socket.io: live updates (queue position, availability)
- Frontend: React + Vite + Tailwind
- Infra: Docker Compose, Nginx (load balancer, 3 API instances)
- Testing: Jest + Supertest, k6 (load tests)

## 5. Architecture
React client → Nginx → 3 stateless Express API servers → Redis + MongoDB + BullMQ workers → mock payment gateway.

- **Redis = speed** (queue, fast seat picking, rate limits)
- **MongoDB = source of truth** (every booking is finally verified and saved here)
- If Redis fails, no data is lost; booking falls back to MongoDB-only mode.
- Architecture style: **modular monolith** (one codebase, clear modules), not microservices.

## 6. Folder structure
```
tatkalrush/
├── apps/
│   ├── api/src/
│   │   ├── modules/      # auth, trains, queue, inventory, booking, payment, waitlist, admin
│   │   ├── middleware/   # auth, rateLimit, admission, idempotency
│   │   ├── workers/      # BullMQ jobs
│   │   └── lib/          # mongo, redis, socket, logger
│   ├── web/              # React frontend
│   └── mock-gateway/     # fake payment gateway (separate Express app)
├── load-tests/           # k6 scripts
├── scripts/              # seed data, consistency checker, bot simulator
├── infra/                # docker-compose.yml, nginx.conf
└── docs/                 # this brief, decisions.md, results.md
```
Each module follows: routes → controller → service → model, plus tests.

## 7. Data model (MongoDB)
- **users**: phone, isVerified, createdAt, riskScore
- **journeys** (one train on one date): trainNo, date, classes[{ code, tatkalOpenAt, fare, racLimit, wlLimit, racUsed, wlCounter }]
- **berths** (one doc per berth per journey): journeyId, class, coach, berthNo, type (LB/MB/UB/SL/SU), status (AVAILABLE/LOCKED/BOOKED), lockedBy, lockExpiresAt
  - index: { journeyId, class, status, type }
- **bookings**: pnr, userId, journeyId, class, status (PENDING_PAYMENT/CONFIRMED/EXPIRED/CANCELLED), passengers[{ name, age, pref, berthId, seatStatus (CNF/RAC/WL), racNo, wlNo }], amount, expiresAt, idempotencyKey (unique)
- **payments**: bookingId, idempotencyKey (unique), gatewayRef (unique), status (INITIATED/SUCCESS/FAILED/REFUNDED)
- **bookingEvents**: append-only audit log

## 8. Redis keys
- `queue:{journeyId}:{class}` – sorted set, waiting room (score = server arrival time)
- `admit:{userId}:{journeyId}` – admission pass, TTL 10 min
- `pool:{journeyId}:{class}:{type}` – set of available berth IDs (SPOP for fast picking)
- `rl:user:{id}`, `rl:ip:{ip}` – token-bucket rate limits (Lua script)
- `avail:{journeyId}:{class}` – live availability counter

## 9. Core flows
- **Waiting room:** at 10:00:00 (server time) users join with ZADD NX; a worker admits N users/sec (ZPOPMIN) and gives admission passes. Booking APIs require a valid pass.
- **Seat allocation:** SPOP a berth ID from the Redis pool → MongoDB conditional update `{ _id, status: "AVAILABLE" } → LOCKED` (final guard). Multi-passenger booking uses a transaction (all-or-nothing). No berths → RAC (atomic counter with limit) → WL → Regret.
- **Payment:** Idempotency-Key header; mock gateway sends HMAC-signed webhook → BullMQ job → transaction confirms booking. If the lock already expired → refund.
- **Lock expiry:** BullMQ delayed job at 5 min + sweeper job every 30 sec as safety net. Freed berth goes back to the pool and triggers waitlist promotion.
- **Cancellation:** freed berth → RAC1 gets berth, WL1 gets RAC slot. Promotions run one at a time per journey+class (single-concurrency queue).
- **Bots:** OTP-verified accounts, account-age rule, rate limits, one queue entry and one active booking per user, behaviour signals → riskScore.
- **Live updates:** Socket.io + Redis adapter, rooms per journey+class, availability broadcast batched every 500 ms.

## 10. Build plan
- **Week 0:** setup – monorepo, TypeScript, Docker (MongoDB replica set + Redis), health check, CI
- **Week 1:** models, seed script, mock OTP login, search, atomic booking lock, transactions, lock expiry, basic UI
  - Test: 1,000 parallel requests for the last berth → exactly 1 success
- **Week 2:** mock gateway, idempotent payments, webhooks, refunds, RAC/WL, cancellation + promotion, PNR page, consistency checker
- **Week 3:** waiting room, Redis seat pool, rate limiting, Socket.io, Nginx + 3 instances, k6 spike test (10,000 users)
- **Week 4:** bot defences + bot simulator, metrics + Grafana, admin dashboard, Redis-down fallback, chaos tests
- **Week 5:** deploy demo, README, demo video, resume bullets

## 11. Rules for Claude while helping
- I am a student building this for placements. **Teach me while you work.**
- Explain every change in **simple words**: what it does and why.
- Work in **small steps**, one module at a time. Ask before big changes.
- After each step, tell me how to run and test it.
- **Do NOT write the full code** for the core logic: berth allocation and locking, payment idempotency, waitlist promotion, waiting-room admission, rate limiter. For these, explain the approach, give hints, and review MY code.
- After finishing a module, quiz me with 3 interview questions on it.
