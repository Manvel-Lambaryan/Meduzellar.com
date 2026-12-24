import AxeBuilder from '@axe-core/playwright';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, mockApi, setColorScheme, test } from './fixtures';

/**
 * The account menu behind the avatar (MA-DEC-028): the person's own name and username.
 * Identity answers come from mockApi, the Messenger username from the fixtures (`@you`); the
 * real API is covered by apps/api's integration tests.
 *
 * Updated 2026-12-24 for the approved redesign (PDF 2.2): Home and the signed-in product open
 * the new menu — a dropdown on desktop, a "Menu" sheet on phones. The Marketplace is protected
 * and keeps the original panel, so the original expectations now run there.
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
const active = {
  accountId: '0193a000-0000-7000-8000-000000000001',
  state: 'ACTIVE',
  requirements: [],
  emailVerified: true,
  phoneVerified: false,
  providers: [],
  hasPassword: true,
};

/** The Marketplace asks who is signed in and loads a catalog; its contents are not under test. */
async function marketplace(page: Page) {
  await mockApi(page, { 'GET account': { json: active } });
  await page.route('**/api/v1/marketplace/**', (route) =>
    route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND' } } }),
  );
}

async function openMenu(page: Page, path = '/marketplace') {
  await page.goto(path);
  await trigger(page).click();
  await expect(identity(page)).toBeVisible();
}

test.beforeEach(async ({ context, page }) => {
  await signIn(context);
  await marketplace(page);
});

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

test('Home: the new menu shows the person, their username and plan', async ({ page }, info) => {
  await mockApi(page, { 'GET account/profile': { json: own() } });
  await openMenu(page, '/home');
  await expect(identity(page)).toContainText('Ani Hakobyan');
  await expect(identity(page)).toContainText('@you, Free plan');
  await expect(identity(page).locator('[aria-hidden="true"]').first()).toHaveText('AH');
  const menu = page.getByTestId('account-menu');
  if (info.project.name === 'desktop') {
    await expect(menu.locator('a, button')).toHaveText([
      'Profile Your professional identity',
      'Personal Settings Account, security and privacy',
      'My Products Manage what you sell',
      'My Shop Design your storefront in Shop Studio',
      'My Library Products you bought',
      'Plan & Usage',
      'Help & Support',
      'Sign Out',
    ]);
  } else {
    await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
    for (const name of [
      /^Jobs & Recruitment/,
      /^Calls & Meetings/,
      /^AI Assistant/,
      /^Personal Settings/,
      /^My Products/,
      /^My Shop/,
      /^Plan & Usage/,
      /^Help & Support/,
    ])
      await expect(menu.getByRole('link', { name })).toBeVisible();
    await expect(menu.getByRole('button', { name: /^My Library/ })).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Sign Out' })).toBeVisible();
  }
});

test('Home: Escape closes the new menu, and Sign Out ends the session', async ({ page }) => {
  await mockApi(page, {
    'GET account/profile': { json: own() },
    'DELETE sessions/current': { status: 204 },
  });
  await openMenu(page, '/home');
  await page.keyboard.press('Escape');
  await expect(identity(page)).toBeHidden();
  await expect(trigger(page)).toBeFocused();
  await trigger(page).click();
  await page.getByRole('button', { name: 'Sign Out' }).click();
  await expect(page).toHaveURL(/\/login$/);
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
  // The new menu names the plan, not the account type; Settings still opens on the workspace.
  await page
    .getByTestId('account-menu')
    .getByRole(page.viewportSize()!.width < 1024 ? 'link' : 'button', {
      name: /^Personal Settings/,
    })
    .click();
  await expect(page).toHaveURL(/\/settings#office\/workspace$/);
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

const wcag = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

for (const scheme of ['light', 'dark', 'midnight'] as const) {
  test(`the open menu has no WCAG A/AA violations (${scheme})`, async ({ page }) => {
    await setColorScheme(page, scheme);
    await mockApi(page, { 'GET account/profile': { json: own() } });
    await openMenu(page);
    const results = await new AxeBuilder({ page }).include('header').withTags(wcag).analyze();
    expect(results.violations.map(({ id, nodes }) => `${id} ×${nodes.length}`)).toEqual([]);
  });

  test(`Home: the new menu has no WCAG A/AA violations (${scheme})`, async ({ page }) => {
    await setColorScheme(page, scheme);
    await mockApi(page, { 'GET account/profile': { json: own() } });
    await openMenu(page, '/home');
    const results = await new AxeBuilder({ page })
      .include('[data-testid="account-menu"]')
      .withTags(wcag)
      .analyze();
    expect(results.violations.map(({ id, nodes }) => `${id} ×${nodes.length}`)).toEqual([]);
  });
}
