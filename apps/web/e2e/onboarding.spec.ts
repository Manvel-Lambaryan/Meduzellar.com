import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  activeServerSession,
  expect,
  mockApi,
  pendingAccount,
  setColorScheme,
  test,
} from './fixtures';

const term = (code: string, en: string) => ({ code, labels: { en }, active: true });

const taxonomy = {
  statuses: [term('student', 'Student'), term('professional', 'Professional')],
  levels: [term('senior', 'Senior'), term('middle', 'Middle')],
  workArrangements: [term('remote', 'Remote')],
  employmentTypes: [term('full-time', 'Full-time')],
  categories: [term('software', 'Software Development'), term('ai-ml', 'AI & ML')],
  specializations: [
    { ...term('backend-developer', 'Backend Developer'), category: 'software' },
    { ...term('ai-engineer', 'AI Engineer'), category: 'ai-ml' },
  ],
  skillGroups: [term('programming-languages', 'Programming Languages')],
  skills: [{ ...term('typescript', 'TypeScript'), groups: ['programming-languages'] }],
  limits: { categories: 16, specializations: 20, skills: 50 },
};

const empty = {
  onboardingState: 'NOT_STARTED',
  step: 1,
  status: null,
  categories: [],
  specializations: [],
  skills: [],
  workArrangements: [],
  employmentTypes: [],
  openToWork: false,
  openToFreelance: false,
  openToCollaboration: false,
  version: 0,
};

/** A stateful stand-in for the profile API; returns what the page sent. */
async function profileApi(page: Page, audience = 'INDIVIDUAL') {
  // /onboarding and /home check the session on the server (MA-DEC-032).
  await activeServerSession(page);
  const sent: Array<Record<string, unknown>> = [];
  const actions: string[] = [];
  let profile: Record<string, unknown> = { ...empty };
  await page.route('**/api/v1/network/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1/network/', '');
    if (path === 'me/onboarding') {
      const state = audience === 'INDIVIDUAL' ? profile.onboardingState : null;
      return route.fulfill({ json: { audience, state } });
    }
    if (path === 'taxonomy') return route.fulfill({ json: taxonomy });
    if (path === 'me/profile/onboarding') {
      actions.push((request.postDataJSON() as { action: string }).action);
      return route.fulfill({ json: profile });
    }
    if (request.method() === 'PATCH') {
      const body = request.postDataJSON() as Record<string, unknown>;
      sent.push(body);
      profile = {
        ...profile,
        ...body,
        onboardingState: 'IN_PROGRESS',
        version: Number(profile.version) + 1,
      };
    }
    return route.fulfill({ json: profile });
  });
  return { sent, actions };
}

const next = (page: Page) => page.getByRole('button', { name: 'Continue', exact: true }).click();
const title = (page: Page, name: string) =>
  expect(page.getByRole('heading', { level: 1, name })).toBeFocused();

test('a User defines several specializations and completes the profile', async ({ page }) => {
  const server = await profileApi(page);
  await page.goto('/onboarding');
  await title(page, 'Tell us about yourself.');
  await page.getByRole('radio', { name: 'Student' }).check({ force: true });
  await next(page);

  await title(page, 'Choose your professional direction.');
  await page.getByRole('checkbox', { name: 'Software Development' }).check({ force: true });
  await page.getByRole('searchbox').fill('AI Eng');
  await page.getByRole('checkbox', { name: 'AI Engineer' }).check({ force: true });
  await next(page);

  await title(page, 'Select your specializations.');
  await page.getByRole('checkbox', { name: 'Backend Developer' }).check({ force: true });
  await page.getByRole('button', { name: 'Primary specialization: Backend Developer' }).click();
  await next(page);

  await title(page, 'Showcase your experience and skills.');
  await page.getByLabel('Backend Developer').selectOption('senior');
  await page.getByText('Programming Languages').click();
  await page.getByRole('checkbox', { name: 'TypeScript' }).check({ force: true });

  // What was saved comes back after a refresh, on the step where the person stopped.
  await page.getByRole('button', { name: 'Back' }).click();
  await title(page, 'Select your specializations.');
  await page.reload();
  await title(page, 'Select your specializations.');
  await expect(page.getByRole('button', { name: 'Remove AI Engineer' })).toBeVisible();
  await next(page);
  await next(page);

  await title(page, 'Your professional identity is ready.');
  await expect(page.getByText('Backend Developer — Senior (primary)')).toBeVisible();
  await page.getByRole('button', { name: 'Complete Profile' }).click();
  await page.waitForURL('/home');
  expect(server.actions).toEqual(['complete']);
  expect(server.sent.at(-1)).toMatchObject({ status: 'student', skills: ['typescript'] });
});

test('onboarding can be skipped without choosing anything', async ({ page }) => {
  const server = await profileApi(page);
  await page.goto('/onboarding');
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await page.waitForURL('/home');
  expect(server.actions).toEqual(['skip']);
});

test('an Office account never sees professional onboarding', async ({ page }) => {
  const server = await profileApi(page, 'OFFICE');
  await page.goto('/onboarding');
  await page.waitForURL('/home');
  expect(server.sent).toEqual([]);
});

for (const scheme of ['light', 'dark', 'midnight'] as const) {
  test(`every step is accessible and fits the screen (${scheme})`, async ({ page }, info) => {
    await setColorScheme(page, scheme);
    await profileApi(page);
    await page.goto('/onboarding');
    for (let step = 1; step <= 5; step += 1) {
      await expect(page.getByText(`Step ${step} of 5`)).toBeVisible();
      if (step === 2) {
        await page.getByRole('checkbox', { name: 'Software Development' }).check({ force: true });
      }
      if (step === 3) {
        await page.getByRole('checkbox', { name: 'Backend Developer' }).check({ force: true });
      }
      const axe = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
        .analyze();
      expect(axe.violations, `step ${step}`).toEqual([]);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      await page.screenshot({
        path: `.playwright/onboarding/${info.project.name}-${scheme}-${step}.png`,
        fullPage: true,
      });
      if (step < 5) await next(page);
    }
  });
}

test('a new registration goes from activation to onboarding', async ({ page }) => {
  await profileApi(page);
  let active = false;
  const account = (state: string, requirements: string[]) => ({
    accountId: '0193a000-0000-7000-8000-000000000001',
    state,
    requirements,
    emailVerified: state === 'ACTIVE',
    phoneVerified: false,
    providers: [],
    hasPassword: true,
  });
  await mockApi(page, {
    'GET account': () => ({
      json: active ? account('ACTIVE', []) : account('PENDING', ['email_verification']),
    }),
    'POST email-verifications': () => {
      active = true;
      return { status: 204 };
    },
  });
  await page.goto('/account/complete');
  await page.getByLabel('Email code').fill('123456');
  await page.getByRole('button', { name: 'Verify email' }).click();
  await page.waitForURL('/onboarding');
});

test('a new Office registration goes from activation to the Home Page', async ({ page }) => {
  await profileApi(page, 'OFFICE');
  let active = false;
  await mockApi(page, {
    'GET account': () => ({
      json: {
        accountId: '0193a000-0000-7000-8000-000000000002',
        state: active ? 'ACTIVE' : 'PENDING',
        requirements: active ? [] : ['email_verification'],
        emailVerified: active,
        phoneVerified: false,
        providers: [],
        hasPassword: true,
      },
    }),
    'POST email-verifications': () => {
      active = true;
      return { status: 204 };
    },
  });
  await page.goto('/account/complete');
  await page.getByLabel('Email code').fill('123456');
  await page.getByRole('button', { name: 'Verify email' }).click();
  await page.waitForURL('/home');
});

test('onboarding needs a session: signed out goes to sign-in, steps left to completion', async ({
  page,
}) => {
  await page.goto('/onboarding');
  await expect(page).toHaveURL(/\/login$/);
  // The completion page reads the account in the browser too.
  await mockApi(page, { 'GET account': { json: pendingAccount } });
  await page
    .context()
    .addCookies([{ name: 'mdz_e2e', value: 'pending', domain: '127.0.0.1', path: '/' }]);
  await page.goto('/onboarding');
  await expect(page).toHaveURL(/\/account\/complete$/);
});

test('the choice made on sign-up is saved when the account becomes active', async ({ page }) => {
  const server = await profileApi(page);
  await page.goto('/register');
  await page.getByRole('button', { name: 'Professional status' }).click();
  await page.getByRole('option', { name: 'Student' }).click();
  await page.getByRole('button', { name: 'Add a specialization' }).click();
  await page.getByRole('combobox', { name: 'Search specializations' }).fill('backend');
  await page.keyboard.press('Enter');
  await page.getByRole('combobox', { name: 'Search specializations' }).fill('');
  await page.getByRole('option', { name: 'AI Engineer' }).click();
  const open = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  expect(open.violations).toEqual([]);
  await page.screenshot({
    path: `.playwright/onboarding/${test.info().project.name}-register-open.png`,
  });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Remove AI Engineer' }).click();
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  expect(axe.violations).toEqual([]);
  await page.screenshot({
    path: `.playwright/onboarding/${test.info().project.name}-register.png`,
    fullPage: true,
  });

  let active = false;
  await mockApi(page, {
    'GET account': () => ({
      json: {
        accountId: '0193a000-0000-7000-8000-000000000001',
        state: active ? 'ACTIVE' : 'PENDING',
        requirements: active ? [] : ['email_verification'],
        emailVerified: active,
        phoneVerified: false,
        providers: [],
        hasPassword: true,
      },
    }),
    'POST email-verifications': () => {
      active = true;
      return { status: 204 };
    },
  });
  await page.goto('/account/complete');
  await page.getByLabel('Email code').fill('123456');
  await page.getByRole('button', { name: 'Verify email' }).click();
  await page.waitForURL('/onboarding');
  expect(server.sent[0]).toMatchObject({
    status: 'student',
    categories: ['software'],
    specializations: [{ code: 'backend-developer', level: null, primary: false }],
  });
});

test('an Organization sign-up has no professional fields', async ({ page }) => {
  await profileApi(page);
  await page.goto('/register');
  await expect(page.getByRole('button', { name: 'Professional status' })).toBeVisible();
  await page.getByRole('radio', { name: 'Organization (Office)' }).check({ force: true });
  await expect(page.getByRole('button', { name: 'Professional status' })).toHaveCount(0);
  await expect(page.getByPlaceholder('Company Name')).toBeVisible();
  await expect(page.getByPlaceholder('Full Name')).toHaveCount(0);
});
