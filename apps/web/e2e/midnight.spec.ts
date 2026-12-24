import type { BrowserContext, Page } from '@playwright/test';
import { expect, setColorScheme, test } from './fixtures';

/**
 * Midnight, the third appearance (MA-DEC-029): chosen in the same switcher as Light and Dark,
 * saved under the same key, applied before first paint, and never changing Light or Dark.
 */
async function signIn(context: BrowserContext) {
  await context.addCookies([
    { name: 'mdz_e2e', value: 'active', domain: '127.0.0.1', path: '/', httpOnly: true },
  ]);
}

const wrapper = (page: Page) => page.locator('[data-theme]:not(html)').first();
const backgroundOf = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((element) => getComputedStyle(element).backgroundColor);

const switchers = [
  { path: '/barev', signedIn: false },
  { path: '/workspace/choose', signedIn: false },
  { path: '/login', signedIn: false },
  { path: '/chat', signedIn: true },
  { path: '/home', signedIn: true },
];

for (const { path, signedIn } of switchers) {
  test(`${path}: the switcher offers Light, Dark and Midnight in one group`, async ({
    page,
    context,
    isMobile,
  }) => {
    if (signedIn) await signIn(context);
    await page.goto(path);
    // 2026-12-24 (MA-DEC-041): the approved phone Messages header has no switcher (PDF p. 93);
    // it is in the Menu sheet (PDF p. 31). `/home` shares that shell (MA-DEC-045).
    if ((path === '/chat' || path === '/home') && isMobile)
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
    const group = page.getByRole('group', { name: 'Color theme' });
    const buttons = group.getByRole('button');
    await expect(buttons).toHaveCount(3);
    for (const [index, name] of ['Light mode', 'Dark mode', 'Midnight mode'].entries()) {
      await expect(buttons.nth(index)).toHaveAccessibleName(name);
      await expect(buttons.nth(index)).toHaveAttribute('title', name);
    }
    await group.getByRole('button', { name: 'Midnight mode' }).click();
    await expect(group.getByRole('button', { name: 'Midnight mode' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(group.getByRole('button', { name: 'Dark mode' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'midnight');
    expect(await page.evaluate(() => localStorage.getItem('welcome-theme'))).toBe('midnight');
  });
}

test('Midnight stays through navigation, reload and a new tab', async ({ page, context }) => {
  await setColorScheme(page, 'light');
  await page.goto('/login');
  await page.getByRole('button', { name: 'Midnight mode' }).click();
  await expect(wrapper(page)).toHaveAttribute('data-theme', 'midnight');

  await page.getByRole('link', { name: 'Sign up' }).click();
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByRole('button', { name: 'Midnight mode' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'midnight');
  await expect(wrapper(page)).toHaveAttribute('data-theme', 'midnight');

  const second = await context.newPage();
  await second.goto('/workspace/choose');
  await expect(second.locator('html')).toHaveAttribute('data-theme', 'midnight');
  await expect(second.getByRole('button', { name: 'Midnight mode' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await second.close();

  await page.getByRole('button', { name: 'Dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => localStorage.getItem('welcome-theme'))).toBe('dark');
});

test('arrow keys, Home and End move between the theme buttons', async ({ page }) => {
  await page.goto('/login');
  const button = (name: string) => page.getByRole('button', { name });
  await button('Light mode').focus();
  await page.keyboard.press('ArrowRight');
  await expect(button('Dark mode')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(button('Midnight mode')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(button('Light mode')).toBeFocused();
  await page.keyboard.press('End');
  await expect(button('Midnight mode')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(button('Midnight mode')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Home');
  await expect(button('Light mode')).toBeFocused();
});

test('a saved Midnight applies before the page scripts run (no flash)', async ({ page }) => {
  await setColorScheme(page, 'midnight');
  // No JavaScript bundle: only the server HTML and the root layout's inline script.
  await page.route('**/_next/static/chunks/**/*.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: '' }),
  );
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'midnight');
  await expect(wrapper(page)).toHaveAttribute('data-theme', 'system');
  expect(await backgroundOf(page, '[data-theme="system"]')).toBe('rgb(0, 0, 0)');
});

test('Light and Dark keep their own colours; Midnight is black', async ({ page, context }) => {
  await signIn(context);
  // 2026-12-24 (MA-DEC-041): the chat now uses the signed-in palette of the approved screens
  // (PDF p. 187: Light white and blue-grey, Dark graphite, Midnight navy). Sign in is unchanged.
  const expected = {
    light: { login: 'rgb(230, 243, 255)', chat: 'rgb(246, 248, 252)' },
    dark: { login: 'rgb(2, 11, 34)', chat: 'rgb(17, 19, 23)' },
    midnight: { login: 'rgb(0, 0, 0)', chat: 'rgb(6, 13, 29)' },
  } as const;
  for (const scheme of ['light', 'dark', 'midnight'] as const) {
    await setColorScheme(page, scheme);
    await page.goto('/login');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await backgroundOf(page, '[data-theme]:not(html)'), `login ${scheme}`).toBe(
      expected[scheme].login,
    );
    await page.goto('/chat');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    expect(await backgroundOf(page, '[data-theme]:not(html)'), `chat ${scheme}`).toBe(
      expected[scheme].chat,
    );
  }
});

const shots = [
  '/barev',
  '/workspace/choose',
  '/login',
  '/register',
  '/account/recovery',
  '/privacy',
  '/no-such-page',
  '/home',
  '/chat',
  '/chat/meduzellar-team',
];

test('Midnight screenshots of the implemented pages', async ({ page, context }, info) => {
  await signIn(context);
  await setColorScheme(page, 'midnight');
  for (const path of shots) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'midnight');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(0);
    await page.screenshot({
      path: `.playwright/midnight/${info.project.name}${path.replace(/\//g, '-')}.png`,
    });
  }
});
