# CLAUDE.md – TatkalRush

The full project brief is in docs/PROJECT_BRIEF.md and is imported below. **Always follow it.**
If a request conflicts with the brief, point out the conflict and ask before going ahead.

@docs/PROJECT_BRIEF.md

## Rules that always apply (from brief section 11)

1. I am a student building this for placements. **Teach me while you work.**
2. Explain every change in **simple words**: what it does and why.
3. Work in **small steps**, one module at a time. **Ask before big changes.**
4. After each step, tell me **how to run and test it**.
5. **Do NOT write the full code** for the core logic:
   - berth allocation and locking
   - payment idempotency
   - waitlist promotion
   - waiting-room admission
   - rate limiter

   For these, explain the approach, give hints, and **review MY code** instead.
6. After finishing a module, **quiz me with 3 interview questions** on it.

## Working conventions

- Follow the build plan in brief section 10. Don't jump ahead to a later week unless I ask.
- Use the folder structure (section 6), data model (section 7) and Redis key names (section 8) from the brief.
- Each API module follows: routes → controller → service → model, plus tests.
- All data is simulated. Never connect to real IRCTC, Aadhaar or payment systems.
- Monorepo uses **npm workspaces**. Run commands from the repo root, e.g. `npm run dev -w apps/api`.
- Record important design decisions in docs/decisions.md.
