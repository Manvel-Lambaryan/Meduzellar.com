import { expect, test as base, type Page } from '@playwright/test';

/**
 * Public routes, with their expected status, robots directive and main heading.
 * `schemes` lists the color schemes with a distinct rendering: Coming Soon and
 * the 404 are always dark, so one visual baseline covers them.
 */
export const routes = [
  {
    name: 'coming-soon',
    path: '/',
    status: 200,
    robots: 'index, follow',
    heading: /Coming Soon/,
    schemes: ['dark'],
  },
  {
    name: 'welcome',
    path: '/barev',
    status: 200,
    robots: 'noindex, nofollow',
    heading: /Meduzellar/,
    schemes: ['light', 'dark'],
  },
  {
    name: 'workspace',
    path: '/workspace/choose',
    status: 200,
    robots: 'noindex, nofollow',
    heading: /Meduzellar/,
    schemes: ['light', 'dark'],
  },
  {
    name: 'login',
    path: '/login',
    status: 200,
    robots: 'noindex, nofollow',
    heading: /Sign in/,
    schemes: ['light', 'dark'],
  },
  {
    name: 'register',
    path: '/register',
    status: 200,
    robots: 'noindex, nofollow',
    heading: /Create Account/,
    schemes: ['light', 'dark'],
  },
  {
    name: 'not-found',
    path: '/this-page-does-not-exist',
    status: 404,
    robots: 'noindex',
    heading: /Page Not Found/,
    schemes: ['dark'],
  },
] as const;

/**
 * Fails the test on any browser console error, uncaught exception or CSP
 * violation. The expected 404 document response is the only tolerated error.
 */
export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error' && !/status of 404/.test(message.text())) {
          errors.push(message.text());
        }
      });
      page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
      await use(errors);
      expect(errors, 'browser console errors').toEqual([]);
    },
    { auto: true },
  ],
});

export async function setColorScheme(page: Page, scheme: 'light' | 'dark') {
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
}

export { expect };
