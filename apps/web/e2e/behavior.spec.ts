import type { Page } from '@playwright/test';
import {
  activeServerSession,
  expect,
  mockApi,
  pendingAccount,
  setColorScheme,
  test,
} from './fixtures';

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
    // <html> carries the saved theme too (root layout); the page's own wrapper is what is checked.
    await expect(page.locator('[data-theme]:not(html)')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('button', { name: 'Dark mode' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: 'Light mode' }).click();
    await page.getByRole('link', { name: 'Meduzellar home' }).click();
    await expect(page).toHaveURL(/\/barev$/);
    // <html> carries the saved theme too (root layout); the page's own wrapper is what is checked.
    await expect(page.locator('[data-theme]:not(html)')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('button', { name: 'Light mode' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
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

  test('sign-in validates locally, then signs in through the API', async ({ page }) => {
    await activeServerSession(page);
    const sent: unknown[] = [];
    await mockApi(page, {
      'POST sessions': (request) => {
        sent.push(request.postDataJSON());
        return sent.length === 1
          ? { status: 401, json: { error: { code: 'UNAUTHENTICATED' } } }
          : { status: 201, json: { sessionId: 'x', expiresAt: '2027-01-01T00:00:00Z' } };
      },
      'GET account': { json: { ...pendingAccount, state: 'ACTIVE', requirements: [] } },
    });
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Enter your email address.')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Email' })).toBeFocused();
    expect(sent).toEqual([]);
    await page.getByRole('textbox', { name: 'Email' }).fill('person@example.com');
    await page.getByLabel('Password', { exact: true }).fill('not-a-real-password');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('status')).toHaveText('Email or password is incorrect.');
    await page.getByRole('button', { name: 'Sign in' }).click();
    // An ACTIVE account goes on through account completion to the Home Page (2026-12-09).
    await expect(page).toHaveURL(/\/home$/);
    expect(sent).toEqual([
      { email: 'person@example.com', password: 'not-a-real-password' },
      { email: 'person@example.com', password: 'not-a-real-password' },
    ]);
    // The session is an HttpOnly cookie set by the API; nothing of it lands in web storage.
    // The only key allowed is the Home Page's own "animation already played" flag
    // (MA-DEC-023), written once the video starts.
    const stored = await page.evaluate(() => [localStorage.length, Object.keys(sessionStorage)]);
    expect(stored[0]).toBe(0);
    expect(stored[1]).toEqual((stored[1] as string[]).length ? ['mz:home-animation-played'] : []);
  });

  test('an account that still needs its email code goes to Complete your account', async ({
    page,
  }) => {
    await mockApi(page, {
      'POST sessions': { status: 201, json: { sessionId: 'x', expiresAt: '2027-01-01T00:00:00Z' } },
      'GET account': { json: { ...pendingAccount, requirements: ['email_verification'] } },
    });
    await page.goto('/login');
    await page.getByRole('textbox', { name: 'Email' }).fill('person@example.com');
    await page.getByLabel('Password', { exact: true }).fill('the-right-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/account\/complete$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check your email');
  });

  test('a suspended account is told why after the right password', async ({ page }) => {
    await mockApi(page, {
      'POST sessions': {
        status: 403,
        json: {
          error: {
            code: 'FORBIDDEN',
            fields: [{ field: 'account', code: 'ACCOUNT_UNAVAILABLE' }],
          },
        },
      },
    });
    await page.goto('/login');
    await page.getByRole('textbox', { name: 'Email' }).fill('person@example.com');
    await page.getByLabel('Password', { exact: true }).fill('the-right-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('status')).toHaveText(
      'This account can’t be used right now. Contact support for help.',
    );
    await expect(page).toHaveURL(/\/login$/);
  });

  test('registration accepts the Terms version the API currently requires', async ({ page }) => {
    let body: unknown;
    await mockApi(page, {
      'GET config': { json: { consentVersion: 2, providers: [] } },
      'POST register': (request) => {
        body = request.postDataJSON();
        return {
          status: 201,
          json: { accountId: pendingAccount.accountId, verificationPending: true },
        };
      },
      'GET account': { json: pendingAccount },
    });
    await page.goto('/register');
    await page.getByLabel('Email address').fill('person@example.com');
    await page.getByLabel('Password', { exact: true }).fill('a-long-enough-password');
    await page.getByLabel('Confirm password').fill('a-long-enough-password');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page).toHaveURL(/\/account\/complete$/);
    expect(body).toMatchObject({ consentVersion: 2 });
  });

  test('without SMS, registration asks for email only and sends no phone', async ({ page }) => {
    let body: unknown;
    await mockApi(page, {
      'GET config': { json: { consentVersion: 1, providers: [], phoneVerification: false } },
      'POST register': (request) => {
        body = request.postDataJSON();
        return {
          status: 201,
          json: { accountId: pendingAccount.accountId, verificationPending: true },
        };
      },
      'GET account': { json: pendingAccount },
    });
    await page.goto('/register');
    await expect(page.getByLabel('Email address')).toBeVisible();
    await expect(page.getByLabel(/Phone number/)).toHaveCount(0);
    await page.getByLabel('Email address').fill('person@example.com');
    await page.getByLabel('Password', { exact: true }).fill('a-long-enough-password');
    await page.getByLabel('Confirm password').fill('a-long-enough-password');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page).toHaveURL(/\/account\/complete$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check your email');
    expect(body).toEqual({
      email: 'person@example.com',
      password: 'a-long-enough-password',
      consentVersion: 1,
      intent: 'USER',
    });
  });

  test('a required phone without SMS: asked, checked and sent, no SMS step (owner 2026-12-06)', async ({
    page,
  }) => {
    let body: unknown;
    await mockApi(page, {
      'GET config': {
        json: {
          consentVersion: 1,
          providers: [],
          phoneVerification: false,
          phoneField: 'required',
        },
      },
      'POST register': (request) => {
        body = request.postDataJSON();
        return {
          status: 201,
          json: { accountId: pendingAccount.accountId, verificationPending: true },
        };
      },
      'GET account': { json: pendingAccount },
    });
    await page.goto('/register');
    await expect(page.getByLabel('Phone number', { exact: true })).toHaveAttribute('required');
    await page.getByLabel('Email address').fill('person@example.com');
    await page.getByLabel('Password', { exact: true }).fill('a-long-enough-password');
    await page.getByLabel('Confirm password').fill('a-long-enough-password');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.getByText('Enter your phone number.')).toBeVisible();
    expect(body).toBeUndefined();
    await page.getByLabel('Phone number', { exact: true }).fill('091 23 45 67');
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page).toHaveURL(/\/account\/complete$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check your email');
    expect(body).toMatchObject({ email: 'person@example.com', phone: '+37491234567' });
  });

  test('registration enforces the account contract, then registers through the API', async ({
    page,
  }) => {
    const sent: unknown[] = [];
    await mockApi(page, {
      'GET config': { json: { consentVersion: 1, providers: [], phoneVerification: true } },
      'POST register': (request) => {
        sent.push(request.postDataJSON());
        return sent.length === 1
          ? {
              status: 400,
              json: {
                error: {
                  code: 'VALIDATION_FAILED',
                  fields: [{ field: 'password', code: 'PASSWORD_BREACHED' }],
                },
              },
            }
          : {
              status: 201,
              json: { accountId: pendingAccount.accountId, verificationPending: true },
            };
      },
      'GET account': { json: pendingAccount },
    });
    await page.goto('/register');
    await expect(page.getByLabel('Phone number (optional)')).not.toHaveAttribute('required');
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
    await page.getByLabel('Phone number').fill('12');
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.getByText('Enter a valid phone number for Armenia (+374).')).toBeVisible();
    expect(sent).toEqual([]);
    await page.getByLabel('Phone number').fill('091 23 45 67');
    await page.getByLabel('Password', { exact: true }).fill('a-long-enough-password');
    await page.getByLabel('Confirm password').fill('a-long-enough-password');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Continue with GitHub' }).click();
    await expect(page.getByRole('status')).toHaveText('GitHub sign-in is not available yet.');
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(
      page.getByText('This password appeared in a data breach. Choose a different one.'),
    ).toBeVisible();
    await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page).toHaveURL(/\/account\/complete$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check your email');
    expect(sent[1]).toEqual({
      email: 'person@example.com',
      phone: '+37491234567',
      password: 'a-long-enough-password',
      consentVersion: 1,
      intent: 'USER',
    });
  });

  test('Google, GitHub and Apple stay unavailable until the API enables a provider', async ({
    page,
  }) => {
    await page.goto('/login');
    for (const name of ['Google', 'GitHub', 'Apple']) {
      await page.getByRole('button', { name: `Continue with ${name}` }).click();
      await expect(page.getByRole('status')).toHaveText(`${name} sign-in is not available yet.`);
    }
  });

  test('Google starts an OIDC redirect when the API enables it', async ({ page }) => {
    let body: unknown;
    await mockApi(page, {
      'GET config': { json: { consentVersion: 1, providers: ['google'] } },
      'POST oauth/google/start': (request) => {
        body = request.postDataJSON();
        return {
          json: {
            authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=s',
            expiresAt: '2027-01-01T00:00:00Z',
          },
        };
      },
    });
    await page.route('https://accounts.google.com/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>Google</title><h1>Provider</h1>' }),
    );
    await page.goto('/login');
    await page.getByRole('button', { name: 'Continue with Google' }).click();
    await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\//);
    expect(body).toEqual({ returnPath: '/account/complete' });
  });

  test('a Google email match asks for proof before linking', async ({ page }) => {
    await activeServerSession(page);
    const confirm: unknown[] = [];
    await mockApi(page, {
      'POST links/pending/proof': { status: 202 },
      'POST links/pending/confirm': (request) => {
        confirm.push(request.postDataJSON());
        return confirm.length === 1
          ? {
              status: 400,
              json: {
                error: {
                  code: 'VALIDATION_FAILED',
                  fields: [{ field: 'code', code: 'CODE_INCORRECT' }],
                  attemptsLeft: 4,
                },
              },
            }
          : { json: { linked: true, provider: 'google' } };
      },
      'GET account': { json: { ...pendingAccount, state: 'ACTIVE', requirements: [] } },
    });
    await page.goto('/login?outcome=link_required&provider=google');
    await expect(page.getByRole('region', { name: 'Link your account' })).toContainText(
      'An account with this email already exists. To link Google',
    );
    await expect(page).toHaveURL(/\/login$/);
    await page.getByRole('button', { name: 'Email me a code instead' }).click();
    await expect(page.getByRole('status')).toHaveText(
      'If this account can be linked, we sent a code to its email.',
    );
    await page.getByLabel('Code from your email').fill('123456');
    await page.getByRole('button', { name: 'Link Google' }).click();
    await expect(page.getByText('That code is not correct. 4 attempts left.')).toBeVisible();
    await page.getByLabel('Code from your email').fill('654321');
    await page.getByRole('button', { name: 'Link Google' }).click();
    // Linked to an active account: the Home Page, as after any sign-in (MA-DEC-023).
    await expect(page).toHaveURL(/\/home$/);
    expect(confirm).toEqual([{ code: '123456' }, { code: '654321' }]);
  });

  test('a failed provider sign-in is reported without a session', async ({ page }) => {
    await page.goto('/login?outcome=failed');
    await expect(page.getByRole('status')).toHaveText(
      'Sign-in with your provider didn’t complete. Try again.',
    );
  });

  test('a GitHub account without a verified email is told why', async ({ page }) => {
    await page.goto('/login?outcome=email_unavailable&provider=github');
    await expect(page.getByRole('status')).toHaveText(
      'GitHub didn’t share a verified email address. Verify an email in your GitHub settings, then try again, or sign up with email.',
    );
    await expect(page).toHaveURL(/\/login$/);
  });

  test('a provider hand-off shows the branded progress and gives the form back on failure', async ({
    page,
  }) => {
    await mockApi(page, {
      'GET config': { json: { consentVersion: 1, providers: ['google', 'github'] } },
    });
    let answer: () => void = () => {};
    await page.route(
      '**/api/v1/auth/oauth/github/start',
      (route) =>
        new Promise<void>((resolve) => {
          answer = () =>
            resolve(
              // Not an HTTPS provider URL: refused like an unavailable provider (no console error).
              route.fulfill({ json: { authorizationUrl: 'http://example.com/', expiresAt: '' } }),
            );
        }),
    );
    await page.goto('/login');
    await page.getByLabel('Email').fill('ani@example.com');
    await page.getByRole('button', { name: 'Continue with GitHub' }).click();
    const progress = page.getByRole('heading', { name: 'Signing you in…' });
    await expect(progress).toBeFocused();
    await expect(page.getByText('Opening GitHub…')).toBeVisible();
    await expect(page.getByLabel('Email')).toBeHidden();
    answer();
    await expect(progress).toBeHidden();
    await expect(page.getByRole('status')).toHaveText('GitHub sign-in is not available right now.');
    await expect(page.getByLabel('Email')).toHaveValue('ani@example.com');
    await expect(page.getByRole('button', { name: 'Continue with GitHub' })).toBeVisible();
  });

  test('the account check after a provider callback is branded from the first paint', async ({
    request,
  }) => {
    const html = await (await request.get('/account/complete?outcome=signed_in')).text();
    expect(html).toContain('data-auth-progress');
    expect(html).toContain('Signing you in…');
  });

  test('the country picker searches by name or code and works from the keyboard', async ({
    page,
  }) => {
    await mockApi(page, {
      'GET config': { json: { consentVersion: 1, providers: [], phoneVerification: true } },
    });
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

test.describe('Complete your account (DSG-28)', () => {
  test('verifies the email code, then the phone code, then activates', async ({ page }) => {
    await activeServerSession(page);
    let requirements = [...pendingAccount.requirements];
    const calls: string[] = [];
    await mockApi(page, {
      'GET account': () => ({
        json: {
          ...pendingAccount,
          requirements,
          state: requirements.length ? 'PENDING' : 'ACTIVE',
        },
      }),
      'POST email-verifications': (request) => {
        const { code } = request.postDataJSON() as { code: string };
        calls.push(`email:${code}`);
        if (code !== '111111') {
          return {
            status: 400,
            json: {
              error: {
                code: 'VALIDATION_FAILED',
                fields: [{ field: 'code', code: 'CODE_INCORRECT' }],
                attemptsLeft: 4,
              },
            },
          };
        }
        requirements = ['phone_verification'];
        return { status: 204 };
      },
      'POST email-verifications/resend': {
        status: 429,
        json: { error: { code: 'RATE_LIMITED', retryAfter: 42 } },
      },
      'POST phone-verifications': () => {
        calls.push('send-sms');
        return {
          json: {
            expiresAt: '2027-01-01T00:00:00Z',
            resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
          },
        };
      },
      'POST phone-verifications/confirm': () => {
        calls.push('phone');
        requirements = [];
        return { status: 204 };
      },
    });
    await page.goto('/account/complete');
    await expect(page.locator('section[data-mode]')).toHaveAttribute('data-mode', 'sign-up');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check your email');
    const progress = page.getByRole('list', { name: 'Account setup progress' });
    await expect(progress.getByRole('listitem')).toHaveText(['1Email (current step)', '2Phone']);
    await page.getByRole('button', { name: 'Verify email' }).click();
    await expect(page.getByText('Enter the 6-digit code.')).toBeVisible();
    // Pasted codes keep all six digits even with separators.
    await page.getByLabel('Email code').fill('123 456');
    await expect(page.getByLabel('Email code')).toHaveValue('123456');
    await page.getByLabel('Email code').fill('12a3456789');
    await expect(page.getByLabel('Email code')).toHaveValue('123456');
    await page.getByRole('button', { name: 'Verify email' }).click();
    await expect(page.getByText('That code is not correct. 4 attempts left.')).toBeVisible();
    await expect(page.getByLabel('Email code')).toBeFocused();
    await page.getByRole('button', { name: 'Resend code' }).click();
    await expect(page.getByRole('status')).toHaveText(
      'Please wait before requesting another code.',
    );
    await expect(page.getByRole('button', { name: /Resend code in \d+s/ })).toBeVisible();
    await page.getByLabel('Email code').fill('111111');
    await page.getByRole('button', { name: 'Verify email' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Verify your phone');
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await expect(progress.getByRole('listitem')).toHaveText([
      '✓Email (completed)',
      '2Phone (current step)',
    ]);
    await page.getByRole('button', { name: 'Send code' }).click();
    await expect(page.getByRole('status')).toHaveText('We sent a code to your phone.');
    await page.getByLabel('Phone code').fill('222222');
    await page.getByRole('button', { name: 'Verify phone' }).click();
    // Activated: account completion continues to the Home Page (2026-12-09).
    await expect(page).toHaveURL(/\/home$/);
    expect(calls).toEqual(['email:123456', 'email:111111', 'send-sms', 'phone']);
  });

  test('a social account adds its phone and consent first', async ({ page }) => {
    let body: unknown;
    let requirements = ['phone', 'consent'];
    await mockApi(page, {
      'GET account': () => ({
        json: { ...pendingAccount, requirements, hasPassword: false, providers: ['google'] },
      }),
      'POST account/completion': (request) => {
        body = request.postDataJSON();
        requirements = ['phone_verification'];
        return { json: { requirements } };
      },
    });
    await page.goto('/account/complete');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Complete your account');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('Enter your phone number.')).toBeVisible();
    await expect(page.getByText(/Accept the Terms of Service/)).toBeVisible();
    await page.getByLabel('Phone number').fill('091 23 45 67');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Verify your phone');
    await expect(page.getByText('We’ll text a 6-digit code to +374 •• ••• 567.')).toBeVisible();
    expect(body).toEqual({ phone: '+37491234567', consentVersion: 1 });
  });

  test('email-code activation (MA-DEC-019): a Google account adds phone and consent, verifies its email, no phone step', async ({
    page,
  }) => {
    await activeServerSession(page);
    let requirements = ['email_verification', 'phone', 'consent'];
    let phoneVerified = false;
    const calls: string[] = [];
    await mockApi(page, {
      'GET account': () => ({
        json: {
          ...pendingAccount,
          requirements,
          state: requirements.length ? 'PENDING' : 'ACTIVE',
          emailVerified: !requirements.includes('email_verification'),
          phoneVerified,
          hasPassword: false,
          providers: ['google'],
        },
      }),
      'POST account/completion': () => {
        calls.push('completion');
        requirements = ['email_verification'];
        return { json: { requirements } };
      },
      'POST email-verifications': () => {
        calls.push('email');
        requirements = [];
        return { status: 204 };
      },
      'POST phone-verifications': () => {
        calls.push('send-sms');
        phoneVerified = true;
        return { status: 500 };
      },
    });
    await page.goto('/account/complete');
    const progress = page.getByRole('list', { name: 'Account setup progress' });
    await expect(progress.getByRole('listitem')).toHaveText(['1Details (current step)', '2Email']);
    await page.getByLabel('Phone number').fill('091 23 45 67');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check your email');
    await expect(progress.getByRole('listitem')).toHaveText([
      '✓Details (completed)',
      '2Email (current step)',
    ]);
    await page.getByLabel('Email code').fill('111111');
    await page.getByRole('button', { name: 'Verify email' }).click();
    // Activated: account completion continues to the Home Page (2026-12-09).
    await expect(page).toHaveURL(/\/home$/);
    // No SMS was requested: the email code never stands in for phone verification.
    expect(calls).toEqual(['completion', 'email']);
  });

  test('an expired session returns to sign-in with a message', async ({ page }) => {
    await mockApi(page, {
      'GET account': { status: 401, json: { error: { code: 'UNAUTHENTICATED' } } },
    });
    await page.goto('/account/complete');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('status')).toHaveText('Your session has ended. Sign in again.');
  });

  test('sign out ends the session', async ({ page }) => {
    let signedOut = false;
    await mockApi(page, {
      'GET account': { json: pendingAccount },
      'DELETE sessions/current': () => {
        signedOut = true;
        return { status: 204 };
      },
    });
    await page.goto('/account/complete');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(signedOut).toBe(true);
  });
});

test.describe('Password recovery (DSG-19)', () => {
  test('Forgot password leads to a code-based reset', async ({ page }) => {
    const sent: unknown[] = [];
    await mockApi(page, {
      'POST recovery': (request) => {
        sent.push(request.postDataJSON());
        return { status: 202 };
      },
      'POST recovery/complete': (request) => {
        sent.push(request.postDataJSON());
        return sent.length === 2
          ? {
              status: 409,
              json: {
                error: {
                  code: 'STATE_CONFLICT',
                  fields: [{ field: 'challenge', code: 'CODE_EXPIRED' }],
                  attemptsLeft: 0,
                },
              },
            }
          : { status: 204 };
      },
    });
    await page.goto('/login');
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await expect(page).toHaveURL(/\/account\/recovery$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reset your password');
    await page.getByRole('button', { name: 'Send code' }).click();
    await expect(page.getByText('Enter your email address.')).toBeVisible();
    await page.getByLabel('Email address').fill('person@example.com');
    await page.getByRole('button', { name: 'Send code' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Choose a new password');
    await expect(page.getByRole('status')).toHaveText(
      'If an account uses this email, we sent it a code.',
    );
    await page.getByLabel('Code from your email').fill('123456');
    await page.getByLabel('New password', { exact: true }).fill('another-long-password');
    await page.getByLabel('Confirm new password').fill('another-long-password');
    await page.getByRole('button', { name: 'Reset password' }).click();
    await expect(page.getByText('Request a new code.')).toBeVisible();
    await page.getByRole('button', { name: 'Reset password' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Password changed');
    expect(sent).toEqual([
      { email: 'person@example.com' },
      { challenge: '123456', newPassword: 'another-long-password' },
      { challenge: '123456', newPassword: 'another-long-password' },
    ]);
    await page.getByRole('link', { name: 'Back to Sign in' }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('each code digit is drawn centered in its own cell', async ({ page }) => {
    await mockApi(page, { 'POST recovery': () => ({ status: 202 }) });
    await page.goto('/account/recovery');
    await page.getByLabel('Email address').fill('person@example.com');
    await page.getByRole('button', { name: 'Send code' }).click();
    const input = page.getByLabel('Code from your email');
    // A pasted code with spaces, as copied from the email, keeps its six digits.
    await input.fill('749 11');
    await expect(input).toHaveValue('74911');
    const cells = input.locator('xpath=following-sibling::span[1]/span');
    await expect(cells).toHaveText(['7', '4', '9', '1', '1', '']);
    // The field's own text is invisible, so only the cells show digits.
    expect(await input.evaluate((element) => getComputedStyle(element).color)).toBe(
      'rgba(0, 0, 0, 0)',
    );
    for (let index = 0; index < 5; index++) {
      const box = (await cells.nth(index).boundingBox())!;
      const glyph = await cells.nth(index).evaluate((cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        const rect = range.getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      });
      expect(Math.abs(glyph.x - (box.x + box.width / 2))).toBeLessThan(2);
      expect(Math.abs(glyph.y - (box.y + box.height / 2))).toBeLessThan(3);
    }
  });
});

test.describe('Bot check (Cloudflare Turnstile)', () => {
  const siteKey = '1x00000000000000000000AA';
  /** Stands in for Cloudflare's api.js: renders nothing and issues a token per action. */
  async function fakeTurnstile(page: Page, behavior: 'pass' | 'error' = 'pass') {
    const rendered: Array<Record<string, unknown>> = [];
    await page.exposeFunction('reportTurnstileRender', (options: Record<string, unknown>) =>
      rendered.push(options),
    );
    await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js*', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `window.turnstile = {
          render(el, o) {
            window.reportTurnstileRender({ sitekey: o.sitekey, action: o.action, appearance: o.appearance });
            setTimeout(() => ${behavior === 'pass' ? "o.callback('token-' + o.action)" : "o['error-callback']('300030')"}, 10);
            return 'widget-1';
          },
          reset() {},
          remove() {},
        };`,
      }),
    );
    return rendered;
  }

  test('registration sends a Turnstile token for the register action', async ({ page }) => {
    const rendered = await fakeTurnstile(page);
    let token: string | undefined;
    await mockApi(page, {
      'GET config': { json: { consentVersion: 1, providers: [], turnstileSiteKey: siteKey } },
      'POST register': (request) => {
        token = request.headers()['x-turnstile-token'];
        return {
          status: 201,
          json: { accountId: pendingAccount.accountId, verificationPending: true },
        };
      },
      'GET account': { json: pendingAccount },
    });
    await page.goto('/register');
    await page.getByLabel('Email address').fill('person@example.com');
    await page.getByLabel('Password', { exact: true }).fill('a-long-enough-password');
    await page.getByLabel('Confirm password').fill('a-long-enough-password');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page).toHaveURL(/\/account\/complete$/);
    expect(token).toBe('token-register');
    expect(rendered).toEqual([
      { sitekey: siteKey, action: 'register', appearance: 'interaction-only' },
    ]);
  });

  test('recovery sends a token for the recovery action', async ({ page }) => {
    await fakeTurnstile(page);
    let token: string | undefined;
    await mockApi(page, {
      'GET config': { json: { consentVersion: 1, providers: [], turnstileSiteKey: siteKey } },
      'POST recovery': (request) => {
        token = request.headers()['x-turnstile-token'];
        return { status: 202 };
      },
    });
    await page.goto('/account/recovery');
    await page.getByLabel('Email address').fill('person@example.com');
    await page.getByRole('button', { name: 'Send code' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Choose a new password');
    expect(token).toBe('token-recovery');
  });

  test('a failed check stops the request and says what to do', async ({ page }) => {
    await fakeTurnstile(page, 'error');
    let called = false;
    await mockApi(page, {
      'GET config': { json: { consentVersion: 1, providers: [], turnstileSiteKey: siteKey } },
      'POST recovery': () => {
        called = true;
        return { status: 202 };
      },
    });
    await page.goto('/account/recovery');
    await page.getByLabel('Email address').fill('person@example.com');
    await page.getByRole('button', { name: 'Send code' }).click();
    await expect(page.getByRole('status')).toHaveText(
      'We couldn’t confirm you’re human. Reload the page and try again.',
    );
    expect(called).toBe(false);
  });

  test('without a site key no script loads and no token is sent', async ({ page }) => {
    let scriptRequested = false;
    await page.route('https://challenges.cloudflare.com/**', (route) => {
      scriptRequested = true;
      return route.abort();
    });
    let token: string | undefined = 'unset';
    await mockApi(page, {
      'POST recovery': (request) => {
        token = request.headers()['x-turnstile-token'];
        return { status: 202 };
      },
    });
    await page.goto('/account/recovery');
    await page.getByLabel('Email address').fill('person@example.com');
    await page.getByRole('button', { name: 'Send code' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Choose a new password');
    expect(token).toBeUndefined();
    expect(scriptRequested).toBe(false);
  });

  test('the page CSP allows only Cloudflare Turnstile as an extra script and frame host', async ({
    page,
  }) => {
    const response = await page.goto('/register');
    const csp = response?.headers()['content-security-policy'] ?? '';
    const directive = (name: string) =>
      csp
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${name} `));
    expect(directive('frame-src')).toBe('frame-src https://challenges.cloudflare.com');
    expect(directive('script-src')).toMatch(
      /^script-src 'self' 'nonce-[^']+' 'strict-dynamic' https:\/\/challenges\.cloudflare\.com$/,
    );
  });
});

test.describe('Password recovery sign-in', () => {
  test('a completed reset signs this browser in', async ({ page }) => {
    await activeServerSession(page);
    await mockApi(page, {
      'POST recovery': { status: 202 },
      'POST recovery/complete': { json: { signedIn: true } },
      'GET account': { json: { ...pendingAccount, state: 'ACTIVE', requirements: [] } },
    });
    await page.goto('/account/recovery');
    await page.getByLabel('Email address').fill('person@example.com');
    await page.getByRole('button', { name: 'Send code' }).click();
    await page.getByLabel('Code from your email').fill('123456');
    await page.getByLabel('New password', { exact: true }).fill('another-long-password');
    await page.getByLabel('Confirm new password').fill('another-long-password');
    await page.getByRole('button', { name: 'Reset password' }).click();
    await expect(page).toHaveURL(/\/account\/complete$/);
    // Activated: account completion continues to the Home Page (2026-12-09).
    await expect(page).toHaveURL(/\/home$/);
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
