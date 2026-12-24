import AxeBuilder from '@axe-core/playwright';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, mockApi, pendingAccount, setColorScheme, test } from './fixtures';

/**
 * Home Page (`/home`): the theme's supplied video under the product header (MA-DEC-045),
 * behind the same guard as `/chat`. The server-side session answer comes from
 * e2e/mock-identity-api.mjs, chosen by cookie.
 */
async function signIn(context: BrowserContext, account: 'active' | 'pending' | 'down') {
  await context.addCookies([
    { name: 'mdz_e2e', value: account, domain: '127.0.0.1', path: '/', httpOnly: true },
  ]);
}

// These checks use the Dark version; the theme versions are covered below.
test.use({ colorScheme: 'dark' });

const video = (page: Page) => page.getByTestId('home-animation');
const stage = (page: Page) => page.getByTestId('home-stage');
const points = (page: Page) => page.getByRole('navigation', { name: 'Meduzellar sections' });

/** H.264 needs a browser with proprietary codecs (Chrome, Edge, Safari, Firefox). */
const playsMp4 = (page: Page) =>
  video(page).evaluate((element: HTMLVideoElement) =>
    Boolean(element.canPlayType('video/mp4; codecs="avc1.640032"')),
  );

/** What the destinations ask for; the Home Page itself needs none of it. */
async function mockDestinations(page: Page) {
  await mockApi(page, { 'GET account': { json: {} } });
  const options = {
    types: [],
    fields: [],
    technologies: [],
    details: {
      delivery: [],
      license: [],
      platforms: [],
      repository: [],
      updates: [],
      support: [],
    },
    currency: 'USD',
  };
  await page.route('**/api/v1/marketplace/**', (route) =>
    route.fulfill({
      json: route.request().url().endsWith('/options') ? options : { items: [] },
    }),
  );
}

/**
 * What the videos paint, in their own 2048×1272 pixels (the same in all three): each point and
 * the middle of its name, then the round button.
 */
const painted = [
  { name: 'Network', href: '/network', at: [212, 1102], text: [212, 1151] },
  { name: 'Marketplace', href: '/marketplace', at: [537, 1140], text: [537, 1191] },
  { name: 'Jobs & Recruitment', href: '/jobs', at: [861, 1093], text: [861, 1142] },
  { name: 'Messages', href: '/chat', at: [1186, 1134], text: [1186, 1185] },
  { name: 'Calls & Meetings', href: '/calls', at: [1510, 1085], text: [1510, 1136] },
  { name: 'AI Assistant', href: '/ai', at: [1835, 1125], text: [1835, 1174] },
  { name: 'Open the AI Assistant', href: '/ai', at: [1976, 1202], text: [1976, 1202] },
] as const;

/** Where a pixel of the video is on the screen, measured from the playing video itself. */
async function onScreen(page: Page, [x, y]: readonly [number, number]) {
  const box = (await video(page).boundingBox())!;
  return { x: box.x + (x / 2048) * box.width, y: box.y + (y / 1272) * box.height };
}

/** The accessible name of the link that would receive a click at this place. */
const linkAt = (page: Page, place: { x: number; y: number }) =>
  page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('a')?.getAttribute('aria-label') ?? '',
    place,
  );

const address = (href: string) => new RegExp(`${href}$`);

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

test.describe('the video and its points', () => {
  test.beforeEach(async ({ context, page }) => {
    await signIn(context, 'active');
    await mockDestinations(page);
  });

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

  test('shows the picture at its own proportions, without the painted header', async ({ page }) => {
    await page.goto('/home');
    test.skip(!(await playsMp4(page)), 'this browser has no H.264 decoder');
    await expect.poll(() => video(page).evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(2048);
    const picture = (await video(page).boundingBox())!;
    const shown = (await stage(page).boundingBox())!;
    expect(picture.width / picture.height).toBeCloseTo(2048 / 1272, 2);
    expect(picture.width).toBeCloseTo(shown.width, 0);
    expect(picture.y + picture.height).toBeCloseTo(shown.y + shown.height, 0);
    // The painted header (84 rows) is above the visible box, and nothing else is cut.
    expect(shown.y - picture.y).toBeCloseTo((84 / 1272) * picture.height, 0);
    const viewport = page.viewportSize()!;
    expect(shown.x).toBeGreaterThanOrEqual(0);
    expect(shown.x + shown.width).toBeLessThanOrEqual(viewport.width + 0.5);
    expect(shown.y + shown.height).toBeLessThanOrEqual(viewport.height + 0.5);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= window.innerWidth &&
          document.documentElement.scrollHeight <= window.innerHeight,
      ),
    ).toBe(true);
  });

  test('each link covers its painted point and name, at touch size', async ({ page }) => {
    await page.goto('/home');
    await expect(video(page)).toBeVisible();
    for (const target of painted) {
      expect(await linkAt(page, await onScreen(page, target.at)), target.name).toBe(target.name);
      expect(await linkAt(page, await onScreen(page, target.text)), target.name).toBe(target.name);
      const box = (await points(page)
        .getByRole('link', { name: target.name, exact: true })
        .boundingBox())!;
      expect(box.width, target.name).toBeGreaterThanOrEqual(43.5);
      expect(box.height, target.name).toBeGreaterThanOrEqual(43.5);
      const shown = (await stage(page).boundingBox())!;
      expect(box.x, target.name).toBeGreaterThanOrEqual(shown.x - 0.5);
      expect(box.x + box.width, target.name).toBeLessThanOrEqual(shown.x + shown.width + 0.5);
      expect(box.y + box.height, target.name).toBeLessThanOrEqual(shown.y + shown.height + 0.5);
    }
  });

  for (const target of painted) {
    test(`the painted ${target.name} point and name open ${target.href}`, async ({ page }) => {
      for (const place of [target.at, target.text]) {
        await page.goto('/home');
        await expect(video(page)).toBeVisible();
        const spot = await onScreen(page, place);
        await page.mouse.click(spot.x, spot.y);
        await expect(page).toHaveURL(address(target.href));
        // Back on Home the animation has played; the next round measures the still frame.
        await page.evaluate(() => sessionStorage.clear());
      }
    });
  }

  test('the links work after the animation has ended, and from the keyboard', async ({ page }) => {
    await page.goto('/home');
    test.skip(!(await playsMp4(page)), 'this browser has no H.264 decoder');
    await expect
      .poll(() => video(page).evaluate((v: HTMLVideoElement) => Number.isFinite(v.duration)))
      .toBe(true);
    await video(page).evaluate((v: HTMLVideoElement) => (v.currentTime = v.duration - 0.2));
    await expect.poll(() => video(page).evaluate((v: HTMLVideoElement) => v.ended)).toBe(true);
    const jobs = points(page).getByRole('link', { name: 'Jobs & Recruitment' });
    await points(page).getByRole('link', { name: 'Marketplace' }).focus();
    await page.keyboard.press('Tab');
    await expect(jobs).toBeFocused();
    expect(await jobs.evaluate((a) => getComputedStyle(a).outlineStyle)).toBe('solid');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/jobs$/);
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

test.describe('the header and menu', () => {
  test.beforeEach(async ({ context, page }) => {
    await signIn(context, 'active');
    await mockDestinations(page);
  });

  const titles: Record<string, string> = {
    '/network': 'Network · Meduzellar',
    '/network/me': 'My profile · Meduzellar',
    '/marketplace': 'Marketplace · Meduzellar',
    '/jobs': 'Jobs · Meduzellar',
    '/calls': 'Calls & Meetings · Meduzellar',
    '/ai': 'AI Assistant · Meduzellar',
    '/search': 'Search · Meduzellar',
    '/notifications': 'Notifications · Meduzellar',
  };

  async function opens(page: Page, href: string) {
    await expect(page).toHaveURL(address(href));
    if (titles[href]) await expect(page).toHaveTitle(titles[href]);
    if (href === '/chat') await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible();
  }

  test('wide screens: every header link, the logo, search, wishlist and bell', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'the header is replaced by the phone bars below 1024 px');
    const main = () => page.getByRole('navigation', { name: 'Main' });
    const links = [
      ['Network', '/network'],
      ['Marketplace', '/marketplace'],
      ['Jobs & Recruitment', '/jobs'],
      ['Messages', '/chat'],
      ['Calls & Meetings', '/calls'],
      ['AI Assistant', '/ai'],
    ] as const;
    for (const [name, href] of links) {
      await page.goto('/home');
      await main().getByRole('link', { name, exact: true }).click();
      await opens(page, href);
    }
    await page.goto('/home');
    await expect(main().getByRole('link', { name: 'Home' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    for (const [name, href] of [
      ['Search', '/search'],
      ['Wishlist', '/marketplace'],
      [/^Notifications/, '/notifications'],
    ] as const) {
      await page.goto('/home');
      await page.getByRole('banner').getByRole('link', { name }).click();
      await opens(page, href);
    }
    await page.goto('/home');
    await page.keyboard.press('ControlOrMeta+k');
    await opens(page, '/search');
    // The logo leads back.
    await page.getByRole('link', { name: 'Meduzellar Home' }).click();
    await opens(page, '/home');
  });

  test('wide screens: the account menu opens the profile and the settings', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'phones use the Menu sheet, below');
    await page.goto('/home');
    await page.getByRole('button', { name: 'Account' }).click();
    await page
      .getByTestId('account-menu')
      .getByRole('link', { name: /^Profile/ })
      .click();
    await opens(page, '/network/me');
    await page.goto('/home');
    await page.getByRole('button', { name: 'Account' }).click();
    await page.getByRole('button', { name: /^Personal Settings/ }).click();
    await expect(page).toHaveURL(/\/settings/);
  });

  test('phones: the bottom bar, the Menu sheet and the top bar', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'wide screens use the header, above');
    const main = () => page.getByRole('navigation', { name: 'Main' });
    for (const [name, href] of [
      ['Network', '/network'],
      ['Marketplace', '/marketplace'],
      [/^Messages/, '/chat'],
    ] as const) {
      await page.goto('/home');
      await main().getByRole('link', { name }).click();
      await opens(page, href);
    }
    for (const [name, href] of [
      [/^Jobs & Recruitment/, '/jobs'],
      [/^Calls & Meetings/, '/calls'],
      [/^AI Assistant/, '/ai'],
      [/^Profile$/, '/network/me'],
    ] as const) {
      await page.goto('/home');
      await main().getByRole('button', { name: 'Menu' }).click();
      await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name }).click();
      await opens(page, href);
    }
    for (const [name, href] of [
      ['Search', '/search'],
      [/^Notifications/, '/notifications'],
    ] as const) {
      await page.goto('/home');
      await page.getByRole('link', { name }).click();
      await opens(page, href);
    }
    await page.goto('/home');
    await main().getByRole('button', { name: 'Menu' }).click();
    await page
      .getByRole('dialog', { name: 'Menu' })
      .getByRole('link', { name: /^Personal Settings/ })
      .click();
    await expect(page).toHaveURL(/\/settings/);
  });
});

/**
 * The final frame stands in whenever the video cannot or should not play (audit F-01),
 * and the animation plays once per browser session (MA-DEC-023).
 */
test.describe('final frame and once per session', () => {
  test.beforeEach(async ({ context }) => signIn(context, 'active'));

  const poster = '/videos/meduzellar-home-full-preview-dark-final.webp';
  const playedFlag = (page: Page) =>
    page.evaluate(() => sessionStorage.getItem('mz:home-animation-played'));
  const messages = (page: Page) => points(page).getByRole('link', { name: 'Messages' });

  async function expectFinalFrame(page: Page) {
    await expect(stage(page)).toHaveAttribute('data-stage', 'final');
    await expect(video(page)).toHaveCount(0);
    expect(await stage(page).evaluate((n) => getComputedStyle(n).backgroundImage)).toContain(
      poster,
    );
    await expect(messages(page)).toBeVisible();
  }

  test('the final frame is served and is the poster behind the video', async ({ page }) => {
    const response = await page.request.get(poster);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('image/webp');
    await page.goto('/home');
    await expect(video(page)).toHaveAttribute('poster', poster);
    expect(await stage(page).evaluate((n) => getComputedStyle(n).backgroundImage)).toContain(
      poster,
    );
  });

  test('a missing video leaves the final frame and working links', async ({ page }) => {
    await page.route('**/videos/meduzellar-home-full-preview-dark.mp4', (route) =>
      route.fulfill({ status: 404 }),
    );
    await page.goto('/home');
    await expectFinalFrame(page);
    expect(await playedFlag(page)).toBeNull();
    await messages(page).click();
    await expect(page).toHaveURL(/\/chat$/);
  });

  test('a video the browser cannot decode leaves the final frame', async ({ page }) => {
    await page.route('**/videos/meduzellar-home-full-preview-dark.mp4', (route) =>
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

  test('Home → Chat → Home shows the final frame, then sign out resets it', async ({
    page,
    isMobile,
  }) => {
    await mockApi(page, { 'DELETE sessions/current': { status: 204 } });
    await page.goto('/home');
    await expect(video(page)).toBeVisible();
    test.skip(!(await playsMp4(page)), 'this browser has no H.264 decoder');
    await expect.poll(() => playedFlag(page)).toBe('1');
    await messages(page).click();
    await expect(page).toHaveURL(/\/chat$/);
    // 2026-12-24 (MA-DEC-041): the chat shares the app's navigation; on phones that is the
    // bottom bar (PDF p. 93), on wide screens still its own section rail.
    await page
      .getByRole('navigation', { name: isMobile ? 'Main' : 'Meduzellar' })
      .getByRole('link', { name: 'Home' })
      .click();
    await expect(page).toHaveURL(/\/home$/);
    await expectFinalFrame(page);
    // A reload in the same tab is the same browser session.
    await page.reload();
    await expectFinalFrame(page);
    await messages(page).click();
    // The Account menu of the page being left closes with it: open it on /chat.
    await expect(page).toHaveURL(/\/chat$/);
    await page.getByRole('button', { name: 'Account' }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(await playedFlag(page)).toBeNull();
  });
});

/**
 * One video and final frame per theme (MA-DEC-031, MA-DEC-045): only the active theme's video
 * loads, choosing a theme plays its video, continuing from the same point while one plays.
 */
test.describe('theme versions', () => {
  test.beforeEach(async ({ context }) => signIn(context, 'active'));

  const version = (theme: 'light' | 'dark' | 'midnight') => ({
    video: `/videos/meduzellar-home-full-preview-${theme}.mp4`,
    poster: `/videos/meduzellar-home-full-preview-${theme}-final.webp`,
    backdrop: `/videos/meduzellar-home-full-preview-${theme}-backdrop.webp`,
  });
  const versions = {
    light: version('light'),
    dark: version('dark'),
    midnight: version('midnight'),
  };
  const background = (page: Page) =>
    stage(page).evaluate((n) => getComputedStyle(n).backgroundImage);
  /** The still behind the video's box, and its size as multiples of that box. */
  const backdrop = (page: Page) =>
    stage(page).evaluate((n) => {
      const style = getComputedStyle(n.parentElement!, '::before');
      const box = n.getBoundingClientRect();
      return {
        image: style.backgroundImage,
        wider: parseFloat(style.width) / box.width,
        taller: parseFloat(style.height) / box.height,
      };
    });
  const position = (page: Page) =>
    video(page).evaluate((v: HTMLVideoElement) => ({
      src: new URL(v.currentSrc).pathname,
      time: v.currentTime,
    }));
  const labels = { light: 'Light mode', midnight: 'Midnight mode', dark: 'Dark mode' };

  /** The theme buttons are in the header; phones have them in the Menu sheet. */
  async function choose(page: Page, theme: 'light' | 'dark' | 'midnight', isMobile: boolean) {
    if (!isMobile) return page.getByRole('button', { name: labels[theme] }).click();
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('button', { name: 'Menu' })
      .click();
    const menu = page.getByRole('dialog', { name: 'Menu' });
    await menu.getByRole('button', { name: labels[theme] }).click();
    await menu.getByRole('button', { name: 'Close' }).click();
  }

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
      const behind = await backdrop(page);
      expect(behind.image).toContain(versions[scheme].backdrop);
      expect(behind.wider).toBeCloseTo(1124 / 768, 2);
      expect(behind.taller).toBeCloseTo(802 / 446, 2);
      for (const still of [versions[scheme].poster, versions[scheme].backdrop]) {
        const response = await page.request.get(still);
        expect(response.headers()['content-type'], still).toContain('image/webp');
      }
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

  test('a theme change while playing continues from the same point', async ({ page, isMobile }) => {
    await setColorScheme(page, 'dark');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/home');
    test.skip(!(await playsMp4(page)), 'this browser has no H.264 decoder');
    await expect.poll(async () => (await position(page)).time).toBeGreaterThan(1.5);
    const before = await position(page);
    await choose(page, 'light', isMobile);
    await expect.poll(async () => (await position(page)).src).toBe(versions.light.video);
    const after = await position(page);
    // Continued, not restarted: later than before the change.
    expect(after.time).toBeGreaterThanOrEqual(before.time);
    await expect(page.getByTestId('home-animation-next')).toHaveCount(0);
    await expect(stage(page)).toHaveAttribute('data-stage', 'video');
    expect(await video(page).evaluate((v: HTMLVideoElement) => !v.paused && !v.ended)).toBe(true);
  });

  test('all six theme changes while playing select the right video, one at a time', async ({
    page,
    isMobile,
  }) => {
    await setColorScheme(page, 'light');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/home');
    test.skip(!(await playsMp4(page)), 'this browser has no H.264 decoder');
    await expect.poll(async () => (await position(page)).time).toBeGreaterThan(0.5);
    const playing = () =>
      page.evaluate(
        () => [...document.querySelectorAll('video')].filter((v) => !v.paused && !v.ended).length,
      );
    let last = (await position(page)).time;
    // light → midnight → light → dark → midnight → dark → light: every ordered pair once.
    for (const next of ['midnight', 'light', 'dark', 'midnight', 'dark', 'light'] as const) {
      await choose(page, next, isMobile);
      await expect.poll(async () => (await position(page)).src).toBe(versions[next].video);
      await expect(page.getByTestId('home-animation-next')).toHaveCount(0);
      await expect(video(page)).toHaveAttribute('data-theme-version', next);
      expect(await playing()).toBe(1);
      const { time } = await position(page);
      expect(time).toBeGreaterThanOrEqual(last);
      last = time;
    }
  });

  test('the surroundings change together with the picture', async ({ page, isMobile }) => {
    await setColorScheme(page, 'dark');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(`**${versions.light.video}`, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/home');
    test.skip(!(await playsMp4(page)), 'this browser has no H.264 decoder');
    await expect.poll(async () => (await position(page)).time).toBeGreaterThan(0.5);
    await choose(page, 'light', isMobile);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    // The light video has not arrived: the dark one plays on, in its own surroundings.
    expect((await position(page)).src).toBe(versions.dark.video);
    expect((await backdrop(page)).image).toContain(versions.dark.backdrop);
    release();
    await expect.poll(async () => (await position(page)).src).toBe(versions.light.video);
    expect((await backdrop(page)).image).toContain(versions.light.backdrop);
  });

  test('a theme chosen after the end plays its video from the start', async ({
    page,
    isMobile,
  }) => {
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
    await choose(page, 'midnight', isMobile);
    await expect(video(page)).toHaveAttribute('src', versions.midnight.video);
    await expect
      .poll(() => video(page).evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0))
      .toBe(true);
    expect((await position(page)).time).toBeLessThan(8);
    await expect(page.locator('video')).toHaveCount(1);
    expect(await background(page)).toContain(versions.midnight.poster);
  });

  test('a theme chosen on a later visit plays its video too', async ({ page, isMobile }) => {
    await setColorScheme(page, 'dark');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.addInitScript(() => sessionStorage.setItem('mz:home-animation-played', '1'));
    await page.goto('/home');
    await expect(stage(page)).toHaveAttribute('data-stage', 'final');
    await choose(page, 'light', isMobile);
    await expect(video(page)).toHaveAttribute('src', versions.light.video);
    await expect(stage(page)).toHaveAttribute('data-stage', 'video');
  });

  test('with reduced motion a chosen theme shows its still, without any video', async ({
    page,
    isMobile,
  }) => {
    await setColorScheme(page, 'dark');
    await page.goto('/home');
    await choose(page, 'light', isMobile);
    await expect(stage(page)).toHaveAttribute('data-stage', 'final');
    await expect(page.locator('video')).toHaveCount(0);
    expect(await background(page)).toContain(versions.light.poster);
  });

  test('the links sit in the same place in every theme', async ({ page }) => {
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
