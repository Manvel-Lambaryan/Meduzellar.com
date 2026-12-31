# Integration scenarios (real browser, real API, nothing mocked)

`network.mjs` (profile ↔ Messenger, relationships, blocking, restriction) and `sharing.mjs`
(post sharing, people search, notices, account switching), plus `journeys.mjs` (relationship
changes, restriction, reverse block, offline recovery, consent withdrawal, a failed first share,
shared polls, an ended session). They create synthetic accounts, so
they run only against a disposable local stack. They are not part of the default Playwright
run (`e2e/` mocks the API).

Needs: local PostgreSQL 17 and Redis that you can throw away, and Google Chrome. Use a shell
without a `.env` file in reach; every setting is listed here.

```sh
export MDZ_TEST_DB_PORT=5432 MDZ_TEST_REDIS_URL=redis://127.0.0.1:6379
export E2E_MAILBOX_DIR="$(mktemp -d)" E2E_WEB_URL=http://localhost:3410

pnpm --filter @meduzellar/api db:local reset meduzellar_test   # wipes that database
pnpm --filter @meduzellar/api build
MEDUZELLAR_API_ORIGIN=http://127.0.0.1:3411 MEDUZELLAR_REALTIME_ORIGIN=http://127.0.0.1:3411 \
  pnpm --filter @meduzellar/web build

# Two API instances and the built web app, each in its own terminal.
node apps/api/test/e2e-server.mjs 3411
node apps/api/test/e2e-server.mjs 3412
MEDUZELLAR_API_ORIGIN=http://127.0.0.1:3411 MEDUZELLAR_REALTIME_ORIGIN=http://127.0.0.1:3411 \
  pnpm --filter @meduzellar/web exec next start --hostname 127.0.0.1 --port 3410

node apps/web/e2e-integration/network.mjs
node apps/web/e2e-integration/sharing.mjs
node apps/web/e2e-integration/journeys.mjs
```

Each scenario expects a freshly reset database and an empty Redis database (rate limits).

Each script exits non-zero on a failed step or an uncaught page error. Screenshots go to
`E2E_SCREENSHOT_DIR` (default: inside the mailbox directory).
