import { expect, setColorScheme, test } from './fixtures';

test.describe('Coming Soon', () => {
  test('early-access registration is visibly unavailable and sends nothing', async ({ page }) => {
    const apiRequests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api')) apiRequests.push(request.url());
    });
    await page.goto('/');
    const form = page.getByRole('form', { name: 'Early access' });
    await expect(form.locator('fieldset')).toHaveAttribute('disabled', '');
    await expect(form.getByRole('textbox', { name: 'Email address' })).toBeDisabled();
    await expect(form.getByRole('button', { name: 'Notify Me' })).toBeDisabled();
    await expect(form).toContainText('Early-access registration opens soon.');
    await expect(
      page.getByRole('list', { name: 'Coming capabilities' }).getByRole('listitem'),
    ).toHaveCount(3);
    expect(apiRequests).toEqual([]);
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
});

test.describe('Workspace choice', () => {
  for (const [action, account] of [
    ['Continue as User', 'Individual (User)'],
    ['Continue as Office', 'Organization (Office)'],
  ] as const) {
    test(`${action} opens sign-in and preselects ${account} on registration`, async ({ page }) => {
      await page.goto('/workspace/choose');
      await page.getByRole('button', { name: action }).click();
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
      await page.getByRole('link', { name: 'Sign up' }).click();
      await expect(page).toHaveURL(/\/register$/);
      await expect(page.getByRole('radio', { name: account })).toBeChecked();
      await page.reload();
      await expect(page.getByRole('radio', { name: account })).toBeChecked();
    });
  }

  test('the wordmark returns to Welcome', async ({ page }) => {
    await page.goto('/workspace/choose');
    await page.getByRole('link', { name: 'Meduzellar home' }).click();
    await expect(page).toHaveURL(/\/barev$/);
  });
});

test.describe('Authentication UI', () => {
  test('switches between sign-in and registration without a document reload', async ({ page }) => {
    await page.goto('/login');
    await page.evaluate(() => Object.assign(window, { authMarker: true }));
    await page.getByRole('link', { name: 'Sign up' }).click();
    await expect(page).toHaveURL(/\/register$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Create Account');
    await page.getByRole('link', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/register$/);
    await expect(page.locator('section[data-mode]')).toHaveAttribute('data-mode', 'sign-up');
    await page.goForward();
    await expect(page.locator('section[data-mode]')).toHaveAttribute('data-mode', 'sign-in');
    expect(await page.evaluate(() => 'authMarker' in window)).toBe(true);
  });

  test('sign-in validates locally and reports that it is unavailable', async ({ page }) => {
    const sent: string[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET') sent.push(request.url());
    });
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Enter your email address.')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Email' })).toBeFocused();
    await page.getByRole('textbox', { name: 'Email' }).fill('person@example.com');
    await page.getByLabel('Password', { exact: true }).fill('not-a-real-password');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('status')).toHaveText(
      'Sign-in is not available yet. Nothing was sent.',
    );
    expect(sent).toEqual([]);
  });

  test('registration enforces the account contract and sends nothing', async ({ page }) => {
    const sent: string[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET') sent.push(request.url());
    });
    await page.goto('/register');
    await expect(page.getByLabel('Phone number')).toHaveAttribute('required', '');
    await expect(page.getByRole('button', { name: 'Country: Armenia +374' })).toBeVisible();
    await page.getByLabel('Phone number').fill('91a234567');
    await page.getByLabel('Email address').fill('person@example.com');
    await page.getByLabel('Password', { exact: true }).fill('too-short');
    await page.getByLabel('Confirm password').fill('different');
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.getByText('Use at least 12 characters.')).toBeVisible();
    await expect(page.getByText('The passwords do not match.')).toBeVisible();
    await expect(page.getByText(/Accept the Terms of Service/)).toBeVisible();
    await expect(page.getByText('Use digits only.')).toBeVisible();
    await page.getByLabel('Phone number').fill('');
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.getByText('Enter your phone number.')).toBeVisible();
    await page.getByLabel('Phone number').fill('12');
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.getByText('Enter a valid phone number for Armenia (+374).')).toBeVisible();
    await page.getByLabel('Phone number').fill('091 23 45 67');
    await page.getByLabel('Password', { exact: true }).fill('a-long-enough-password');
    await page.getByLabel('Confirm password').fill('a-long-enough-password');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.getByRole('status')).toHaveText(
      'Registration is not available yet. Nothing was sent.',
    );
    await page.getByRole('button', { name: 'Continue with GitHub' }).click();
    await expect(page.getByRole('status')).toHaveText('GitHub sign-in is not available yet.');
    expect(sent).toEqual([]);
  });
  test('the country picker searches by name or code and works from the keyboard', async ({
    page,
  }) => {
    await page.goto('/register');
    const trigger = page.getByRole('button', { name: 'Country: Armenia +374' });
    await trigger.click();
    const search = page.getByRole('combobox', { name: 'Search countries by name or code' });
    await expect(search).toBeFocused();
    await expect(page.getByRole('option', { name: /Armenia/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await search.fill('+49');
    await expect(page.getByRole('option')).toHaveText([/Germany\s*\+49/]);
    await search.press('Enter');
    await expect(page.getByRole('listbox')).toBeHidden();
    await expect(page.getByLabel('Phone number')).toBeFocused();
    await expect(page.getByRole('button', { name: 'Country: Germany +49' })).toBeVisible();

    await page.getByRole('button', { name: 'Country: Germany +49' }).press('ArrowDown');
    await search.fill('cana');
    await search.press('ArrowDown');
    await search.press('ArrowUp');
    await expect(search).toHaveAttribute('aria-activedescendant', /-CA$/);
    await search.press('Escape');
    await expect(page.getByRole('listbox')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Country: Germany +49' })).toBeFocused();

    await page.getByRole('button', { name: 'Country: Germany +49' }).click();
    await search.fill('zzzz');
    await expect(page.getByText('No country matches “zzzz”.')).toBeVisible();
    await page.getByRole('heading', { level: 1 }).click();
    await expect(page.getByRole('listbox')).toBeHidden();

    // A number from another country sharing +1, or typed with "+", moves the selection.
    await page.getByLabel('Phone number').fill('+1 416 555 0123');
    await page.getByLabel('Email address').focus();
    await expect(page.getByRole('button', { name: 'Country: Canada +1' })).toBeVisible();
    await expect(page.getByLabel('Phone number')).toHaveValue('(416) 555-0123');
  });
});

test.describe('Theme initialization', () => {
  for (const path of ['/barev', '/workspace/choose', '/login', '/register']) {
    test(`${path} paints the saved theme before hydration`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'light' });
      await page.addInitScript(() => window.localStorage.setItem('welcome-theme', 'dark'));
      // Hold back the app scripts so the check sees the server-rendered page.
      await page.route('**/_next/static/chunks/**', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await route.continue();
      });
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      const scheme = await page.evaluate(() => ({
        root: document.documentElement.dataset.theme,
        page: getComputedStyle(document.querySelector('[data-theme]:not(html)')!).colorScheme,
      }));
      expect(scheme).toEqual({ root: 'dark', page: 'dark' });
    });
  }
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
