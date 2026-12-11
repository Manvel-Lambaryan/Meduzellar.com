import AxeBuilder from '@axe-core/playwright';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, mockApi, pendingAccount, setColorScheme, test } from './fixtures';

/**
 * Home Page (`/home`): the supplied animation, behind the same guard as `/chat`. The
 * server-side session answer comes from e2e/mock-identity-api.mjs, chosen by cookie.
 */
async function signIn(context: BrowserContext, account: 'active' | 'pending' | 'down') {
  await context.addCookies([
    { name: 'mdz_e2e', value: account, domain: '127.0.0.1', path: '/', httpOnly: true },
  ]);
}

// These checks use the original (Dark) version; the theme versions are covered below.
test.use({ colorScheme: 'dark' });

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
    // The Account menu of the page being left closes with it: open it on /chat.
    await expect(page).toHaveURL(/\/chat$/);
    await page.getByRole('button', { name: 'Account' }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(await playedFlag(page)).toBeNull();
  });
});

/**
 * One version of the animation and final frame per theme (MA-DEC-031): only the active
 * theme's video loads, a theme change during playback continues from the same point, and
 * after the end it shows that theme's final frame.
 */
test.describe('theme versions', () => {
  test.beforeEach(async ({ context }) => signIn(context, 'active'));

  const versions = {
    light: { video: '/videos/home-animation-light.mp4', poster: '/videos/home-final-light.webp' },
    dark: { video: '/videos/home-animation.mp4', poster: '/videos/home-final.webp' },
    midnight: {
      video: '/videos/home-animation-midnight.mp4',
      poster: '/videos/home-final-midnight.webp',
    },
  } as const;
  const stage = (page: Page) => page.getByTestId('home-stage');
  const background = (page: Page) =>
    stage(page).evaluate((n) => getComputedStyle(n).backgroundImage);
  const position = (page: Page) =>
    video(page).evaluate((v: HTMLVideoElement) => ({
      src: new URL(v.currentSrc).pathname,
      time: v.currentTime,
    }));

  for (const scheme of ['light', 'dark', 'midnight'] as const) {
    test(`${scheme}: loads only its own video and final frame`, async ({ page }) => {
      const requested: string[] = [];
      page.on('request', (request) => {
        const path = new URL(request.url()).pathname;
        if (path.endsWith('.mp4')) requested.push(path);
      });
      await setColorScheme(page, scheme);
      // setColorScheme also asks for reduced motion; these checks need the animation.
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.goto('/home');
      await expect(video(page)).toHaveAttribute('src', versions[scheme].video);
      await expect(video(page)).toHaveAttribute('poster', versions[scheme].poster);
      expect(await background(page)).toContain(versions[scheme].poster);
      const poster = await page.request.get(versions[scheme].poster);
      expect(poster.headers()['content-type']).toContain('image/webp');
      await page.waitForTimeout(800);
      expect([...new Set(requested)]).toEqual([versions[scheme].video]);
    });
  }

  test('the final frame is right before any script runs', async ({ page }) => {
    await setColorScheme(page, 'midnight');
    await page.route('**/_next/static/chunks/**/*.js', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: '' }),
    );
    await page.goto('/home', { waitUntil: 'domcontentloaded' });
    expect(await background(page)).toContain(versions.midnight.poster);
  });

  test('a theme change while playing continues from the same point', async ({ page }) => {
    await setColorScheme(page, 'dark');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/home');
    test.skip(!(await playsMp4(page)), 'this browser has no H.264 decoder');
    await expect.poll(async () => (await position(page)).time).toBeGreaterThan(1.5);
    const before = await position(page);
    await page.getByRole('button', { name: 'Light mode' }).click();
    await expect.poll(async () => (await position(page)).src).toBe(versions.light.video);
    const after = await position(page);
    // Continued, not restarted: later than before the change, and only by moments.
    expect(after.time).toBeGreaterThanOrEqual(before.time);
    expect(after.time - before.time).toBeLessThan(3);
    await expect(page.getByTestId('home-animation-next')).toHaveCount(0);
    await expect(stage(page)).toHaveAttribute('data-stage', 'video');
    expect(await video(page).evaluate((v: HTMLVideoElement) => !v.paused && !v.ended)).toBe(true);
  });

  test('a theme change after the end shows that theme’s final frame', async ({ page }) => {
    await setColorScheme(page, 'dark');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/home');
    test.skip(!(await playsMp4(page)), 'this browser has no H.264 decoder');
    // Seek only once the length is known: before its metadata loads, duration is NaN.
    await expect
      .poll(() => video(page).evaluate((v: HTMLVideoElement) => Number.isFinite(v.duration)))
      .toBe(true);
    await video(page).evaluate((v: HTMLVideoElement) => (v.currentTime = v.duration - 0.2));
    await expect.poll(() => video(page).evaluate((v: HTMLVideoElement) => v.ended)).toBe(true);
    await page.getByRole('button', { name: 'Midnight mode' }).click();
    await expect(stage(page)).toHaveAttribute('data-stage', 'final');
    await expect(video(page)).toHaveCount(0);
    expect(await background(page)).toContain(versions.midnight.poster);
  });

  test('the clickable areas sit in the same place in every theme', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const boxes: Record<string, unknown> = {};
    for (const scheme of ['light', 'dark', 'midnight'] as const) {
      await setColorScheme(page, scheme);
      await page.goto('/home');
      await expect(stage(page)).toHaveAttribute('data-stage', 'final');
      expect(await background(page)).toContain(versions[scheme].poster);
      boxes[scheme] = await page
        .locator('[data-spot]')
        .evaluateAll((spots) => spots.map((spot) => spot.getBoundingClientRect().toJSON()));
    }
    expect(boxes.light).toEqual(boxes.dark);
    expect(boxes.midnight).toEqual(boxes.dark);
  });
});
