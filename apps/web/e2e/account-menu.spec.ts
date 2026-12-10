import AxeBuilder from '@axe-core/playwright';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, mockApi, setColorScheme, test } from './fixtures';

/**
 * The account menu in the shared navigation bar (MA-DEC-028): the person's own name, username
 * and account type. Identity answers come from mockApi, the Messenger username from the
 * fixtures (`@you`); the real API is covered by apps/api's integration tests.
 */
async function signIn(context: BrowserContext) {
  await context.addCookies([
    { name: 'mdz_e2e', value: 'active', domain: '127.0.0.1', path: '/', httpOnly: true },
  ]);
}

const own = (overrides: Record<string, unknown> = {}) => ({
  givenName: 'Ani',
  familyName: 'Hakobyan',
  displayName: 'Ani Hakobyan',
  accountType: 'PERSONAL',
  ...overrides,
});

const trigger = (page: Page) => page.getByRole('button', { name: 'Account' });
const identity = (page: Page) => page.getByTestId('account-identity');

async function openMenu(page: Page, path = '/home') {
  await page.goto(path);
  await trigger(page).click();
  await expect(identity(page)).toBeVisible();
}

test.beforeEach(async ({ context }) => signIn(context));

test('shows the signed-in person: name first, then username and account type', async ({ page }) => {
  await mockApi(page, { 'GET account/profile': { json: own() } });
  await openMenu(page);
  await expect(identity(page)).toContainText('Ani Hakobyan');
  await expect(identity(page)).toContainText('@you');
  await expect(identity(page)).toContainText('Personal account');
  await expect(identity(page).locator('[aria-hidden="true"]').first()).toHaveText('AH');
  await expect(page.getByText('Your account', { exact: true })).toHaveCount(0);
  // The name is the most prominent text.
  const size = (text: string) =>
    identity(page)
      .getByText(text, { exact: true })
      .evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
  expect(await size('Ani Hakobyan')).toBeGreaterThan(await size('@you'));
  // The menu itself is unchanged, with separators around the items.
  const panel = page.locator(`#${await trigger(page).getAttribute('aria-controls')}`);
  await expect(panel.locator('a, button')).toHaveText([
    'Profile',
    'My products',
    'My shop',
    'Settings',
    'Sign out',
  ]);
  await expect(panel.locator('hr')).toHaveCount(2);
});

test('an organization account, in the Chat header too', async ({ page }) => {
  await mockApi(page, {
    'GET account/profile': {
      json: own({
        givenName: 'Meduzellar',
        familyName: 'Studio',
        displayName: 'Meduzellar Studio',
        accountType: 'ORGANIZATION',
      }),
    },
  });
  await openMenu(page, '/chat');
  await expect(identity(page)).toContainText('Meduzellar Studio');
  await expect(identity(page)).toContainText('Organization account');
});

test('a long name wraps to two lines inside the screen', async ({ page }) => {
  const long =
    'Alexandrina Konstantinopolskaya-Ter-Hovhannisyan Vardanyan Grigoryan Mkrtchyan Sargsyan';
  await mockApi(page, {
    'GET account/profile': {
      json: own({ givenName: 'Alexandrina', familyName: long, displayName: long }),
    },
  });
  await openMenu(page);
  const name = identity(page).getByText(long);
  const box = (await name.boundingBox())!;
  const line = await name.evaluate((node) => parseFloat(getComputedStyle(node).lineHeight));
  expect(box.height).toBeLessThanOrEqual(line * 2 + 1);
  const panel = (await identity(page).locator('..').boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(viewport.width);
});

test('no username yet: none is invented', async ({ page }) => {
  await mockApi(page, { 'GET account/profile': { json: own() } });
  await page.route('**/api/v1/messenger/profile', (route) =>
    route.fulfill({ json: { profile: null } }),
  );
  await openMenu(page);
  await expect(identity(page)).toContainText('Ani Hakobyan');
  await expect(identity(page)).not.toContainText('@');
});

test('no name at all: a neutral title and the person icon, no initials', async ({ page }) => {
  await mockApi(page, {
    'GET account/profile': {
      json: { givenName: null, familyName: null, displayName: null, accountType: null },
    },
  });
  await page.route('**/api/v1/messenger/profile', (route) =>
    route.fulfill({ json: { profile: null } }),
  );
  await openMenu(page);
  await expect(identity(page)).toHaveText('Your account');
  await expect(identity(page).locator('svg')).toHaveCount(1);
});

test('Escape and a click outside close it; focus returns to the trigger', async ({ page }) => {
  await mockApi(page, { 'GET account/profile': { json: own() } });
  await openMenu(page);
  await page.keyboard.press('Escape');
  await expect(identity(page)).toBeHidden();
  await expect(trigger(page)).toBeFocused();
  await trigger(page).click();
  await expect(identity(page)).toBeVisible();
  await page.mouse.click(5, 400);
  await expect(identity(page)).toBeHidden();
});

for (const scheme of ['light', 'dark', 'midnight'] as const) {
  test(`the open menu has no WCAG A/AA violations (${scheme})`, async ({ page }) => {
    await setColorScheme(page, scheme);
    await mockApi(page, { 'GET account/profile': { json: own() } });
    await openMenu(page);
    const results = await new AxeBuilder({ page })
      .include('header')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations.map(({ id, nodes }) => `${id} ×${nodes.length}`)).toEqual([]);
  });
}
