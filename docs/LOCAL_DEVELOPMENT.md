# Local development

Written for: developers running Meduzellar on their own machine.

## One command

```sh
pnpm dev:local
```

This command (`scripts/dev-local.mjs`) does the following:

1. **Checks the tools.** The Node major version must match `.node-version`. It also checks `pnpm` and the git-ignored `.env.local`.
2. **Checks PostgreSQL and Redis** on loopback, at the addresses in `.env.local`:
   - **A service is installed but stopped** (typically after a reboot): it starts it with its own configuration.
     - PostgreSQL: through Postgres.app on macOS.
     - Redis: `redis-server <config>`.
   - **A service is missing:** it stops and says what to do.
   - It never installs, resets or deletes anything.
3. **Runs the API (`pnpm dev:api`) and the web app (`pnpm dev:web`) together.**
   - Ctrl+C stops both.
   - If one of them exits, the other is stopped too.

`pnpm dev:local --check` runs only steps 1 and 2.

## Redis

- **The configuration file is required.** Redis is started only with one, never bare. A bare `redis-server` writes its `dump.rdb` into whatever folder it was started from, for example the repository (that file is git-ignored).
- **Where it looks for the file:** `REDIS_CONF`, then `~/.local/redis/redis.conf`, `/opt/homebrew/etc/redis.conf` and `/usr/local/etc/redis.conf`.
- **Windows:** Redis runs in WSL. Start it there with `wsl -- sudo service redis-server start`.

### Why Redis kept disappearing (2026-12-10)

On the macOS 13 (Intel) development machine:

- **Redis was built from source into `~/.local/redis`.** Homebrew has no prebuilt package there, and the source build failed. That is why `brew services` reports Redis as "not installed".
- **Nothing started it at login**, so every reboot stopped it. The Redis log ends with no shutdown message at each reboot time.
- **A bare `redis-server` was also started once** from the repository folder, which left a `dump.rdb` there.

`pnpm dev:local` starts the configured Redis again when it is not answering.

### What the API does when Redis is down

- **Sessions, rate limits and socket tickets fail closed.** A request that needs Redis answers 503. Authentication, sessions and rate limits are never skipped.
- **Every Redis client has an error handler** and reconnects with a capped backoff (0.2 s up to 5 s).
- **Logging:** the log says once per client that Redis is unavailable (error code only, never the URL), and again when it is back.
- **The Socket.IO adapter's two connections** wait for Redis to come back instead of failing. Before 2026-12-10 the adapter's unhandled `subscribe`/`publish` promises ended the process with `MaxRetriesPerRequestError` a few seconds after start-up.

## First-time setup

1. **Install:**
   - Node (see `.node-version`) and `pnpm` (`corepack enable pnpm`).
   - PostgreSQL 17 on loopback.
   - Redis 7 or newer with a configuration file.
2. **Configure:** copy `.env.example` to `.env.local` and fill in the local values.
3. **Prepare the database:**

   ```sh
   pnpm --filter @meduzellar/api db:local setup meduzellar_dev
   pnpm --filter @meduzellar/api db:local migrate meduzellar_dev
   ```

   The integration tests use `meduzellar_test`; only that database may be reset.

4. **After every pull,** run the `migrate` command again. Migrations are additive and keep
   your data, and a database that falls behind breaks the features whose tables are missing.
   On 2026-12-11, for example, `meduzellar_dev` had no Professional Profile or Marketplace
   tables.

## Browser tests and visual baselines

```sh
pnpm --filter @meduzellar/web test:e2e
```

- **One baseline set per operating system.** Visual baselines live in `apps/web/e2e/__screenshots__/<project>/<name>-<platform>.png`: `win32` on Windows, `darwin` on macOS, `linux` on Linux. Font rasterization differs between systems, so each one is compared only with its own set.
- **macOS 13.** Playwright no longer ships Chromium for macOS 13. Run the tests in the installed Google Chrome:

  ```sh
  PLAYWRIGHT_CHANNEL=chrome pnpm --filter @meduzellar/web test:e2e
  ```

  The `darwin` baselines were made this way.

- **Updating baselines** (`test:e2e:update`) is only for an approved visual change. Review every new image before committing it.

### State on 2026-12-10

- **The `darwin` set is complete (20 images).** It shows the approved design: the three-button theme switcher (MA-DEC-029), the mobile wave backgrounds on `/workspace/choose`, and sign-in and registration.
- **The `win32` set (12 images, from 2026-12-05) needs a Windows machine to bring it up to date.** It has no images for `login` and `register`, and three images predate approved changes:
  - `mobile/workspace-light` and `mobile/workspace-dark`: before the wave backgrounds and the third switcher button.
  - `mobile/welcome-dark`: before the third switcher button.

  Regenerate those three and add `login`/`register` on Windows with `test:e2e:update`, after reviewing the images.
