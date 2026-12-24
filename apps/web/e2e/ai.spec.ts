import AxeBuilder from '@axe-core/playwright';
import type { Page, Route } from '@playwright/test';
import { expect, mockApi, test } from './fixtures';

/**
 * The AI Assistant (MA-DEC-043) against a mocked API. The API, the Gemini SDK and the limits are
 * covered by apps/api (`test:ai`, `test:integration:ai`).
 */
const account = {
  accountId: '0193a000-0000-7000-8000-000000000001',
  state: 'ACTIVE',
  requirements: [],
  emailVerified: true,
  phoneVerified: false,
  providers: [],
  hasPassword: true,
};
const ready = {
  provider: 'Google Gemini',
  model: 'gemini-3.5-flash-lite',
  configured: true,
  allowance: { limit: 20, used: 2, remaining: 18, resetsOn: '2027-01-01' },
};
const sse = (...events: [string, object][]) => ({
  contentType: 'text/event-stream',
  body: events.map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`).join(''),
});

test.beforeEach(async ({ context, page }) => {
  await context.addCookies([
    { name: 'mdz_e2e', value: 'active', domain: '127.0.0.1', path: '/', httpOnly: true },
  ]);
  await mockApi(page, {
    'GET account': { json: account },
    'DELETE sessions/current': { status: 204 },
  });
});

async function open(
  page: Page,
  { status = ready, chat }: { status?: object; chat?: (route: Route) => unknown } = {},
) {
  await page.route('**/api/v1/ai/status', (route) => route.fulfill({ json: status }));
  if (chat) await page.route('**/api/v1/ai/chat', chat);
  await page.goto('/ai');
}

const box = (page: Page) => page.getByRole('textbox', { name: 'Message to Meduzellar AI' });
const turns = (page: Page) =>
  page.getByRole('list', { name: 'Conversation' }).locator(':scope > li');
const shown = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true });
const stored = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('mdz-ai:')));

async function ask(page: Page, text: string) {
  await box(page).fill(text);
  await box(page).press('Enter');
}

test('shows the answer as Markdown, never as HTML, and keeps it after a reload', async ({
  page,
}) => {
  let sent: unknown;
  await open(page, {
    chat: (route) => {
      sent = route.request().postDataJSON();
      return route.fulfill(
        sse(
          ['delta', { text: 'Here is **bold** and `code`.\n\n- one\n- two\n\n' }],
          ['delta', { text: '[docs](https://example.com/a) <img src=x onerror=alert(1)>' }],
          ['done', { finish: 'stop', remaining: 17 }],
        ),
      );
    },
  });
  await ask(page, 'Hi there');
  const answer = turns(page).nth(1);
  await expect(answer.locator('strong')).toHaveText('bold');
  await expect(answer.locator('code')).toHaveText('code');
  await expect(answer.locator('ul > li')).toHaveText(['one', 'two']);
  const link = answer.getByRole('link', { name: 'docs' });
  await expect(link).toHaveAttribute('href', 'https://example.com/a');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  await expect(answer).toContainText('<img src=x onerror=alert(1)>');
  await expect(answer.locator('img[src="x"]')).toHaveCount(0);
  expect(sent).toEqual({ messages: [{ role: 'user', text: 'Hi there' }] });
  await expect(shown(page, '17 of 20 messages left this month')).toBeVisible();

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);

  await page.reload();
  await expect(turns(page)).toHaveCount(2);
  await expect(turns(page).nth(1)).toContainText('Here is bold and code.');
});

test('sends a question entered while the history is still loading', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  // The account arrives late, as it can on a slow connection.
  await page.route('**/api/v1/auth/account', async (route) => {
    await held;
    await route.fulfill({ json: account });
  });
  let sent: unknown;
  await open(page, {
    chat: (route) => {
      sent = route.request().postDataJSON();
      return route.fulfill(sse(['delta', { text: 'Hello' }], ['done', { finish: 'stop' }]));
    },
  });
  await ask(page, 'Early question');
  await expect(box(page)).toHaveValue('Early question');
  release();
  await expect(turns(page)).toHaveCount(2);
  await expect(turns(page).nth(0)).toContainText('Early question');
  await expect(box(page)).toHaveValue('');
  expect(sent).toEqual({ messages: [{ role: 'user', text: 'Early question' }] });
});

test('keeps what was typed before the scripts of the page ran', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/_next/static/**/*.js', async (route) => {
    await held;
    await route.continue();
  });
  await page.route('**/api/v1/ai/status', (route) => route.fulfill({ json: ready }));
  await page.goto('/ai', { waitUntil: 'commit' });
  await box(page).fill('Typed early');
  release();
  await expect(shown(page, '18 of 20 messages left this month')).toBeVisible();
  await expect(box(page)).toHaveValue('Typed early');
});

test('says when the free quota is used up and keeps the question', async ({ page }) => {
  await open(page, {
    chat: (route) =>
      route.fulfill({
        status: 429,
        json: { error: { code: 'AI_QUOTA_EXHAUSTED', retryAfter: 3600 } },
      }),
  });
  await ask(page, 'Hello');
  await expect(page.getByRole('alert').filter({ hasText: 'free daily quota' })).toContainText(
    'Try again in 60 minutes.',
  );
  await expect(turns(page)).toHaveText(['Hello']);
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
});

test('marks an answer that stops short and offers to try again', async ({ page }) => {
  await open(page, {
    chat: (route) =>
      route.fulfill(sse(['delta', { text: 'Half an' }], ['error', { code: 'AI_UNAVAILABLE' }])),
  });
  await ask(page, 'Tell me');
  await expect(turns(page).nth(1)).toContainText('Half an');
  await expect(turns(page).nth(1)).toContainText('This answer was cut off.');
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
});

test('stops an answer on request', async ({ page }) => {
  const held: Route[] = [];
  await open(page, { chat: (route) => void held.push(route) });
  await ask(page, 'Take your time');
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'You stopped before an answer started.' }),
  ).toBeVisible();
  await Promise.all(held.map((route) => route.abort().catch(() => undefined)));
});

test('says it is not set up when the server has no key', async ({ page }) => {
  await open(page, { status: { ...ready, configured: false } });
  await expect(shown(page, /no Google Gemini key is configured/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled();
});

test('says it is unavailable where the API has no assistant', async ({ page }) => {
  await page.goto('/ai');
  await expect(shown(page, 'The assistant isn’t available right now.')).toBeVisible();
});

test('removes the history when the person signs out', async ({ page }) => {
  await open(page, {
    chat: (route) =>
      route.fulfill(sse(['delta', { text: 'Hi' }], ['done', { finish: 'stop', remaining: 17 }])),
  });
  await ask(page, 'Remember me');
  await expect(turns(page).nth(1)).toContainText('Hi');
  await expect.poll(() => stored(page)).toHaveLength(1);
  await page.goto('/home');
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('button', { name: 'Sign Out' }).click();
  await page.waitForURL(/\/login/);
  expect(await stored(page)).toEqual([]);
});
