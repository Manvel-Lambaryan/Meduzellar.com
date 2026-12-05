import { expect, setColorScheme, test } from './fixtures';

test.describe('Coming Soon', () => {
  test('early-access form rejects an invalid email without sending', async ({ page }) => {
    const apiRequests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api')) apiRequests.push(request.url());
    });
    await page.goto('/');
    const form = page.getByRole('form', { name: 'Early access' });
    await expect(form.getByRole('status')).toHaveText(
      'We’ll only use your email to notify you at launch.',
    );
    await form.getByRole('textbox', { name: 'Email address' }).fill('not-an-email');
    await form.getByRole('button', { name: 'Notify Me' }).click();
    await expect(form.getByRole('status')).toHaveText('Please enter a valid email address.');
    await expect(
      page.getByRole('list', { name: 'Coming capabilities' }).getByRole('listitem'),
    ).toHaveCount(3);
    expect(apiRequests).toEqual([]);
  });

  test('early-access form submits a valid email', async ({ page }) => {
    let body: unknown;
    await page.route('**/api/early-access', async (route) => {
      body = route.request().postDataJSON();
      await route.fulfill({ status: 202, json: { status: 'ok' } });
    });
    await page.goto('/');
    const form = page.getByRole('form', { name: 'Early access' });
    await form.getByRole('textbox', { name: 'Email address' }).fill(' person@example.com ');
    await form.getByRole('button', { name: 'Notify Me' }).click();
    await expect(form.getByRole('status')).toContainText('You’re on the list.');
    await expect(form.getByRole('button', { name: 'Notify Me' })).toBeDisabled();
    expect(body).toEqual({ email: 'person@example.com', consent: true, website: '' });
  });

  test('early-access endpoint refuses cross-origin and malformed requests', async ({ request }) => {
    const foreign = await request.post('/api/early-access', {
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      data: { email: 'a@example.com', consent: true },
    });
    expect(foreign.status()).toBe(403);
    const origin = new URL(foreign.url()).origin;
    const invalid = await request.post('/api/early-access', {
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      data: { email: 'nope', consent: true },
    });
    expect(invalid.status()).toBe(400);
    expect(await invalid.json()).toEqual({ error: 'invalid_email' });
  });

  test('does not link to the Welcome page', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('a[href^="/barev"]')).toHaveCount(0);
  });
});

test.describe('Welcome', () => {
  test('switches between light and dark themes', async ({ page }) => {
    await setColorScheme(page, 'light');
    await page.goto('/barev');
    const dark = page.getByRole('button', { name: 'Dark mode' });
    const light = page.getByRole('button', { name: 'Light mode' });
    await dark.click();
    await expect(dark).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-theme]').first()).toHaveAttribute('data-theme', 'dark');
    await light.click();
    await expect(light).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-theme]').first()).toHaveAttribute('data-theme', 'light');
  });

  test('Get Started opens the workspace choice', async ({ page }) => {
    await page.goto('/barev');
    await page.getByRole('link', { name: /Get Started/ }).click();
    await expect(page).toHaveURL(/\/workspace\/choose$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('carries theme selections between Welcome and workspace choice', async ({ page }) => {
    await setColorScheme(page, 'light');
    await page.goto('/barev');
    await page.getByRole('button', { name: 'Dark mode' }).click();
    await page.getByRole('link', { name: /Get Started/ }).click();
    await expect(page).toHaveURL(/\/workspace\/choose$/);
    await expect(page.locator('[data-theme]')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('button', { name: 'Dark mode' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: 'Light mode' }).click();
    await page.getByRole('link', { name: 'Meduzellar home' }).click();
    await expect(page).toHaveURL(/\/barev$/);
    await expect(page.locator('[data-theme]')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('button', { name: 'Light mode' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

test.describe('Workspace choice', () => {
  for (const [action, message] of [
    ['Continue as User', 'Personal workspace onboarding is currently unavailable.'],
    ['Continue as Office', 'Organization workspace onboarding is currently unavailable.'],
  ] as const) {
    test(`${action} reports that onboarding is unavailable`, async ({ page }) => {
      await page.goto('/workspace/choose');
      await expect(page.getByRole('status')).toHaveText(
        'Workspace onboarding is currently unavailable.',
      );
      await page.getByRole('button', { name: action }).click();
      await expect(page.getByRole('status')).toHaveText(message);
      await expect(page).toHaveURL(/\/workspace\/choose$/);
    });
  }

  test('the wordmark returns to Welcome', async ({ page }) => {
    await page.goto('/workspace/choose');
    await page.getByRole('link', { name: 'Meduzellar home' }).click();
    await expect(page).toHaveURL(/\/barev$/);
  });
});

test.describe('404', () => {
  test('Go to Home and the wordmark open the site root', async ({ page }) => {
    await page.goto('/missing-page');
    await expect(page.getByRole('link', { name: 'Meduzellar' }).first()).toHaveAttribute(
      'href',
      '/',
    );
    await expect(page.locator('a[href^="/barev"]')).toHaveCount(0);
    await page.getByRole('link', { name: 'Go to Home' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Coming Soon');
  });
});
