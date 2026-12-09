import AxeBuilder from '@axe-core/playwright';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, mockApi, pendingAccount, test } from './fixtures';

/**
 * Home Page (`/home`): the supplied animation, behind the same guard as `/chat`. The
 * server-side session answer comes from e2e/mock-identity-api.mjs, chosen by cookie.
 */
async function signIn(context: BrowserContext, account: 'active' | 'pending' | 'down') {
  await context.addCookies([
    { name: 'mdz_e2e', value: account, domain: '127.0.0.1', path: '/', httpOnly: true },
  ]);
}

const video = (page: Page) => page.getByTestId('home-animation');

/** H.264 needs a browser with proprietary codecs (Chrome, Edge, Safari, Firefox). */
const playsMp4 = (page: Page) =>
  video(page).evaluate((element: HTMLVideoElement) =>
    Boolean(element.canPlayType('video/mp4; codecs="avc1.640028"')),
  );

test.describe('route protection', () => {
  test('a signed-out visitor is sent to sign in', async ({ page }) => {
    await page.goto('/home');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('an account that still needs verification is sent to completion', async ({
    page,
    context,
  }) => {
    await signIn(context, 'pending');
    await mockApi(page, { 'GET account': { json: pendingAccount } });
    await page.goto('/home');
    await expect(page).toHaveURL(/\/account\/complete$/);
    await expect(video(page)).toHaveCount(0);
  });

  test('fails closed when the sign-in service cannot answer', async ({ page, context }) => {
    await signIn(context, 'down');
    await page.goto('/home');
    await expect(
      page.getByRole('heading', { name: 'We couldn’t check your sign-in' }),
    ).toBeVisible();
    await expect(video(page)).toHaveCount(0);
  });
});

test.describe('animation and entries', () => {
  test.beforeEach(async ({ context }) => signIn(context, 'active'));

  test('plays once, muted, without controls, and keeps its last frame', async ({ page }) => {
    await page.goto('/home');
    const element = video(page);
    await expect(element).toBeVisible();
    expect(
      await element.evaluate((v: HTMLVideoElement) => ({
        muted: v.muted,
        controls: v.controls,
        loop: v.loop,
        playsInline: v.playsInline,
      })),
    ).toEqual({ muted: true, controls: false, loop: false, playsInline: true });
    test.skip(!(await playsMp4(page)), 'this browser has no H.264 decoder');
    await expect
      .poll(() => element.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0);
    // Jump close to the end and let it finish: it stops on the last frame, no restart.
    await element.evaluate((v: HTMLVideoElement) => (v.currentTime = v.duration - 0.3));
    await expect.poll(() => element.evaluate((v: HTMLVideoElement) => v.ended)).toBe(true);
    await page.waitForTimeout(600);
    const after = await element.evaluate((v: HTMLVideoElement) => ({
      ended: v.ended,
      paused: v.paused,
      atEnd: v.duration - v.currentTime < 0.1,
    }));
    expect(after).toEqual({ ended: true, paused: true, atEnd: true });
  });

  test('Communication opens Chat while the animation is playing', async ({ page }) => {
    await page.goto('/home');
    await page.getByRole('link', { name: /^Communication/ }).click();
    await expect(page).toHaveURL(/\/chat$/);
    await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible();
  });

  test('Messages opens Chat', async ({ page }) => {
    await page.goto('/home');
    await page.getByRole('link', { name: 'Messages', exact: true }).click();
    await expect(page).toHaveURL(/\/chat$/);
  });

  test('both entries sit inside the screen, at touch size, with no scrolling', async ({ page }) => {
    await page.goto('/home');
    const viewport = page.viewportSize()!;
    for (const link of [
      page.getByRole('link', { name: 'Messages', exact: true }),
      page.getByRole('link', { name: /^Communication/ }),
    ]) {
      const box = (await link.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    }
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= window.innerWidth &&
          document.documentElement.scrollHeight <= window.innerHeight,
      ),
    ).toBe(true);
  });

  test('has no WCAG A/AA violations', async ({ page }) => {
    await page.goto('/home');
    await expect(video(page)).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations.map(({ id, nodes }) => `${id} ×${nodes.length}`)).toEqual([]);
  });
});

/**
 * The final frame stands in whenever the video cannot or should not play (audit F-01),
 * and the animation plays once per browser session (MA-DEC-023).
 */
test.describe('final frame and once per session', () => {
  test.beforeEach(async ({ context }) => signIn(context, 'active'));

  const stage = (page: Page) => page.getByTestId('home-stage');
  const playedFlag = (page: Page) =>
    page.evaluate(() => sessionStorage.getItem('mz:home-animation-played'));

  async function expectFinalFrame(page: Page) {
    await expect(stage(page)).toHaveAttribute('data-stage', 'final');
    await expect(video(page)).toHaveCount(0);
    expect(await stage(page).evaluate((n) => getComputedStyle(n).backgroundImage)).toContain(
      '/videos/home-final.webp',
    );
    await expect(page.getByRole('link', { name: 'Messages', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Communication/ })).toBeVisible();
  }

  test('the final frame is served and is the poster behind the video', async ({ page }) => {
    const poster = await page.request.get('/videos/home-final.webp');
    expect(poster.status()).toBe(200);
    expect(poster.headers()['content-type']).toContain('image/webp');
    await page.goto('/home');
    await expect(video(page)).toHaveAttribute('poster', '/videos/home-final.webp');
    expect(await stage(page).evaluate((n) => getComputedStyle(n).backgroundImage)).toContain(
      '/videos/home-final.webp',
    );
  });

  test('a missing video leaves the final frame and working entries', async ({ page }) => {
    await page.route('**/videos/home-animation.mp4', (route) => route.fulfill({ status: 404 }));
    await page.goto('/home');
    await expectFinalFrame(page);
    expect(await playedFlag(page)).toBeNull();
    await page.getByRole('link', { name: /^Communication/ }).click();
    await expect(page).toHaveURL(/\/chat$/);
  });

  test('a video the browser cannot decode leaves the final frame', async ({ page }) => {
    await page.route('**/videos/home-animation.mp4', (route) =>
      route.fulfill({ status: 200, contentType: 'video/mp4', body: Buffer.from('not a video') }),
    );
    await page.goto('/home');
    await expectFinalFrame(page);
    expect(await playedFlag(page)).toBeNull();
  });

  test('refused autoplay leaves the final frame', async ({ page }) => {
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = () =>
        Promise.reject(new DOMException('autoplay refused', 'NotAllowedError'));
    });
    await page.goto('/home');
    await expectFinalFrame(page);
  });

  test('reduced motion shows the final frame without the video', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/home');
    await expectFinalFrame(page);
  });

  test('Home → Communication → Chat → Home shows the final frame, then sign out resets it', async ({
    page,
  }) => {
    await mockApi(page, { 'DELETE sessions/current': { status: 204 } });
    await page.goto('/home');
    await expect(video(page)).toBeVisible();
    test.skip(!(await playsMp4(page)), 'this browser has no H.264 decoder');
    await expect.poll(() => playedFlag(page)).toBe('1');
    await page.getByRole('link', { name: /^Communication/ }).click();
    await expect(page).toHaveURL(/\/chat$/);
    await page
      .getByRole('navigation', { name: 'Meduzellar' })
      .getByRole('link', { name: 'Home' })
      .click();
    await expect(page).toHaveURL(/\/home$/);
    await expectFinalFrame(page);
    // A reload in the same tab is the same browser session.
    await page.reload();
    await expectFinalFrame(page);
    await page.getByRole('link', { name: 'Messages', exact: true }).click();
    await page.getByRole('button', { name: 'Account' }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(await playedFlag(page)).toBeNull();
  });
});
