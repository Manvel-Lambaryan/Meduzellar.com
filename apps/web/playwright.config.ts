import { defineConfig, devices } from '@playwright/test';

const port = 3311;
const identityPort = 3312;
// Optional: an installed browser instead of Playwright's Chromium, for machines Playwright no
// longer supports (macOS 13): PLAYWRIGHT_CHANNEL=chrome. Unset, nothing changes.
const channel = process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {};

/**
 * Browser acceptance tests for the public web pages.
 *
 * Runs against a local production build (`next build` first, see the
 * `test:e2e` script). Visual baselines live next to the specs and are
 * platform-specific; regenerate them only after an intended visual change.
 */
export default defineConfig({
  testDir: './e2e',
  outputDir: './.playwright/results',
  // One baseline set per operating system: font rasterization differs between them.
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{arg}-{platform}{ext}',
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  reporter: [['list'], ['html', { outputFolder: './.playwright/report', open: 'never' }]],
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.01,
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
    },
  },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], ...channel, viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'], ...channel, viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: [
    {
      // Answers the server-side session check behind /chat (see the file for why).
      command: 'node e2e/mock-identity-api.mjs',
      url: `http://127.0.0.1:${identityPort}/health`,
      env: { MOCK_IDENTITY_PORT: String(identityPort) },
      reuseExistingServer: false,
      timeout: 10_000,
    },
    {
      command: `next start --hostname 127.0.0.1 --port ${port}`,
      url: `http://127.0.0.1:${port}/`,
      // No socket server in the browser suite: the live chat shows its "no live updates" state.
      env: {
        MEDUZELLAR_API_ORIGIN: `http://127.0.0.1:${identityPort}`,
        MEDUZELLAR_REALTIME_ORIGIN: 'none',
      },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
