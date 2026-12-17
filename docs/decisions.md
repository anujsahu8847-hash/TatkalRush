# Design decisions

Short notes on *why* we chose something. Add one entry per important decision.

## Week 0
- **npm workspaces** for the monorepo: built into npm, no extra tool to install.
- **MongoDB as a 1-node replica set** in Docker: transactions only work on a replica set.
  `directConnection=true` in the URI lets the API (running outside Docker) connect to it.
- **`createApp()` separate from `server.ts`**: tests can call the app without opening a port or connecting to databases.
- **`/health` returns 503 when Mongo or Redis is down**: Nginx (Week 3) can then stop sending traffic to a broken instance.
