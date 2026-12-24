import AxeBuilder from '@axe-core/playwright';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, liveChat, mockApi, pendingAccount, setColorScheme, test } from './fixtures';

/**
 * Chat (DSG-12): the live private chat UI with mocked Messenger answers (e2e/fixtures.ts),
 * the sample groups, channels and AI, and the authenticated navigation into them. The
 * server-side session answer comes from e2e/mock-identity-api.mjs, chosen by cookie.
 * Real messaging is proven by the two-user test against the real stack, not here.
 */
async function signIn(context: BrowserContext, account: 'active' | 'pending' | 'consent' | 'down') {
  await context.addCookies([
    { name: 'mdz_e2e', value: account, domain: '127.0.0.1', path: '/', httpOnly: true },
  ]);
}

const activeAccount = { ...pendingAccount, state: 'ACTIVE', requirements: [], emailVerified: true };

async function open(page: Page, id: string, name: string) {
  await page.goto(`/chat/${id}`);
  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
}

/** Every control the conversation renders, including those folded away on narrow screens. */
const actions = (page: Page) =>
  page.getByRole('toolbar', { name: 'Conversation actions' }).locator('button[aria-label]');

test.describe('route protection', () => {
  test('a signed-out visitor is sent to sign in', async ({ page }) => {
    await page.goto('/chat/meduzellar-team');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('an account that still needs verification cannot open Chat', async ({ page, context }) => {
    await signIn(context, 'pending');
    await mockApi(page, { 'GET account': { json: pendingAccount } });
    await page.goto('/chat');
    await expect(page).toHaveURL(/\/account\/complete$/);
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Chats' })).toHaveCount(0);
  });

  test('an ACTIVE account with new Terms to accept goes back to completion', async ({
    page,
    context,
  }) => {
    await signIn(context, 'consent');
    await mockApi(page, {
      'GET account': { json: { ...activeAccount, requirements: ['consent'] } },
    });
    await page.goto('/chat');
    await expect(page).toHaveURL(/\/account\/complete$/);
  });

  test('fails closed when the sign-in service cannot answer', async ({ page, context }) => {
    await signIn(context, 'down');
    await page.goto('/chat');
    await expect(
      page.getByRole('heading', { name: 'We couldn’t check your sign-in' }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Chats' })).toHaveCount(0);
  });

  test('a finished account is taken from account completion to the Home Page', async ({
    page,
    context,
  }) => {
    await signIn(context, 'active');
    await mockApi(page, { 'GET account': { json: activeAccount } });
    await page.goto('/account/complete');
    await expect(page).toHaveURL(/\/home$/);
    await expect(page.getByRole('heading', { name: 'Meduzellar Home' })).toBeAttached();
  });

  test('an unknown conversation is a 404', async ({ page, context }) => {
    await signIn(context, 'active');
    const response = await page.goto('/chat/not-a-conversation');
    expect(response?.status()).toBe(404);
  });

  test('a private conversation the viewer is not part of shows nothing of it', async ({
    page,
    context,
  }) => {
    await signIn(context, 'active');
    await page.goto('/chat/0193a000-0000-7000-8000-0000000000ff');
    await expect(page.getByText('Conversation not found')).toBeVisible();
    await expect(page.getByLabel('Message', { exact: true })).toHaveCount(0);
  });
});

test.describe('conversation types and permissions', () => {
  test.beforeEach(async ({ context }) => signIn(context, 'active'));

  test('shows the shell, the preview label and the conversation list', async ({ page }) => {
    await page.goto('/chat');
    await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible();
    // The sample groups, channels and saved notes sit beside the real chats; screen readers
    // hear that they are samples. The Meduzellar Preview chip shows the samples on their own.
    const list = page.getByRole('navigation', { name: 'Conversations' }).getByRole('link');
    await expect(list).toHaveCount(8);
    await expect(list.filter({ hasText: 'Sample' })).toHaveCount(7);
    await page.getByRole('button', { name: /Meduzellar Preview/ }).click();
    await expect(list).toHaveCount(7);
    await expect(list.filter({ hasText: 'Sample' })).toHaveCount(7);
    // A sample opens at its own address, so a refresh shows it again.
    await list.filter({ hasText: 'Meduzellar News' }).click();
    await expect(page).toHaveURL(/\/chat\/meduzellar-news$/);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Meduzellar News', level: 2 })).toBeVisible();
    await expect(page.getByText(/^Sample conversation for the preview/)).toBeVisible();
  });

  test('private chat: calls and details, never Add participant', async ({ page }) => {
    await open(page, liveChat.id, liveChat.name);
    expect(
      await actions(page).evaluateAll((items) => items.map((i) => i.getAttribute('aria-label'))),
    ).toEqual(['Translate', 'Voice call', 'Video call', 'Conversation details']);
    await expect(page.getByRole('button', { name: 'Add participant' })).toHaveCount(0);
    await expect(page.getByLabel('Message', { exact: true })).toBeVisible();
  });

  test('group chat: controls follow the viewer’s role', async ({ page }) => {
    await open(page, 'meduzellar-team', 'Meduzellar Team');
    await expect(page.getByText('12 members · sample')).toBeVisible();
    await expect(page.getByText('Anna Petrosyan', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add participant' })).toBeVisible();

    await open(page, 'community', 'Community');
    await expect(page.getByRole('button', { name: 'Add participant' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Group settings' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Video call' })).toBeVisible();
  });

  test('channel: subscribers get no composer, the owner can publish', async ({ page }) => {
    await open(page, 'meduzellar-news', 'Meduzellar News');
    await expect(page.getByText('1,248 subscribers')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Thumbs up, 128' })).toBeVisible();
    await expect(page.getByText('2.4K')).toBeVisible();
    await expect(page.getByRole('textbox', { name: /Message|Publication|Comment/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Subscribed' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await open(page, 'product-updates', 'Product Updates');
    await expect(page.getByRole('textbox', { name: 'Publication' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Publication' }).fill('Release notes');
    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(page.getByText('Not published · preview')).toBeVisible();

    await open(page, 'tech-and-ai', 'Tech & AI');
    await expect(page.getByRole('textbox', { name: 'Comment' })).toBeVisible();
  });

  test('AI assistant: AI controls, no calls or participants', async ({ page }) => {
    await open(page, 'meduzellar-ai', 'Meduzellar AI');
    expect(
      await actions(page).evaluateAll((items) => items.map((i) => i.getAttribute('aria-label'))),
    ).toEqual(['New conversation', 'Conversation history', 'AI settings', 'More options']);
    await expect(
      page
        .getByRole('toolbar', { name: 'Conversation actions' })
        .getByRole('button', { name: /call|participant/i }),
    ).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Copy' })).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Regenerate' })).toHaveCount(2);
    await expect(
      page.getByRole('listitem').filter({ hasText: 'Prepare API contracts' }).first(),
    ).toBeVisible();
    await page.getByLabel('Message to Meduzellar AI').fill('Hello');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status').last()).toContainText('isn’t connected yet');
  });

  test('a message written in a sample group is labeled as not sent', async ({ page }) => {
    await open(page, 'meduzellar-team', 'Meduzellar Team');
    await page.getByLabel('Message', { exact: true }).fill('Draft for the preview');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Not sent · preview')).toBeVisible();
    await expect(page.getByRole('status').last()).toContainText('isn’t sent');
  });

  test('private chat: real messages, receipts and no sample label', async ({ page }) => {
    await open(page, liveChat.id, liveChat.name);
    await expect(page.getByText(/^Sample conversation/)).toHaveCount(0);
    await expect(page.getByTestId('peer-status')).toHaveText('Online');
    await expect(page.getByTestId('message')).toHaveCount(3);
    await expect(page.getByText('Live updates aren’t available here')).toBeVisible();
    await page.getByLabel('Message', { exact: true }).fill('Stored for real');
    await page.keyboard.press('Enter');
    const sent = page.getByTestId('message').filter({ hasText: 'Stored for real' });
    await expect(sent).toHaveAttribute('data-status', 'stored');
    await expect(sent.locator('[data-receipt]')).toHaveAttribute('data-receipt', 'sent');
    await expect(page.getByText('Not sent · preview')).toHaveCount(0);
  });

  test('the chat header opens the other person’s real profile, not the viewer’s', async ({
    page,
  }) => {
    await open(page, liveChat.id, liveChat.name);
    // The header opens the conversation information first; its View Profile opens the card.
    await page.getByTestId('peer-profile-button').click();
    await page.getByRole('button', { name: 'View Profile' }).click();
    const card = page.getByTestId('person-profile');
    await expect(card.getByRole('heading', { name: liveChat.name })).toBeVisible();
    await expect(card.getByText('@arman')).toBeVisible();
    await expect(card.getByText('Individual · Online')).toBeVisible();
    await expect(card.getByText('Backend Developer · Senior')).toBeVisible();
    await expect(card.getByText('TypeScript')).toBeVisible();
    await expect(card.getByRole('link', { name: 'Open chat' })).toBeVisible();
    await expect(card.getByText('@you')).toHaveCount(0);
    const scan = await new AxeBuilder({ page })
      .include('[data-testid="person-profile"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(scan.violations).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
  });

  test('a search result opens a stranger’s profile without inventing details', async ({ page }) => {
    await page.goto('/chat');
    await page.getByRole('button', { name: 'New chat', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'New chat' });
    await dialog.getByLabel('Search people').fill('tiko');
    await dialog.getByRole('button', { name: /Tiko Hakobyan, @tiko, view profile/ }).click();
    const card = page.getByTestId('person-profile');
    await expect(card.getByRole('heading', { name: 'Tiko Hakobyan' })).toBeVisible();
    await expect(card.getByText('Online status is shown to people you chat with.')).toBeVisible();
    await expect(card.getByText('No professional details shared.')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Message' })).toBeVisible();
  });

  test('new chat opened before messaging has loaded focuses the search when it appears', async ({
    page,
  }) => {
    let release = () => {};
    const loaded = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/api/v1/messenger/profile', async (route) => {
      await loaded;
      return route.fallback();
    });
    await page.goto('/chat');
    await page.getByRole('button', { name: 'New chat', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'New chat' });
    await expect(dialog).toContainText('Loading…');
    release();
    await expect(dialog.getByLabel('Search people')).toBeFocused();
  });

  test('new chat opens a people search dialog', async ({ page }) => {
    await page.goto('/chat');
    await page.getByRole('button', { name: 'New chat', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'New chat' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Search people')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
});

test.describe('layout', () => {
  test.beforeEach(async ({ context }) => signIn(context, 'active'));

  test('phone: list and conversation are separate screens with a back action', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'phone layout');
    // Real chats and samples share the list and the same back action.
    await page.goto('/chat');
    await page.getByRole('link', { name: new RegExp(liveChat.name) }).click();
    await expect(page.getByRole('heading', { level: 2, name: liveChat.name })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Chats' })).toBeHidden();
    await page.getByRole('link', { name: 'Back to chats' }).click();
    await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible();
    await expect(page).toHaveURL(/\/chat$/);
    await page.goto('/chat/meduzellar-team');
    await expect(page.getByRole('heading', { level: 2, name: 'Meduzellar Team' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to chats' }).click();
    await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible();
    await expect(page).toHaveURL(/\/chat$/);
  });

  test('desktop: rail, sidebar and conversation side by side', async ({ page, isMobile }) => {
    test.skip(isMobile, 'desktop layout');
    await open(page, 'meduzellar-news', 'Meduzellar News');
    await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Meduzellar' })).toBeVisible();
    const sidebar = page.getByRole('navigation', { name: 'Conversations' });
    expect(await sidebar.evaluate((n) => n.scrollWidth <= n.clientWidth)).toBe(true);
  });

  test('sample data is labeled in every conversation, on every screen size', async ({ page }) => {
    for (const id of ['meduzellar-team', 'meduzellar-news', 'meduzellar-ai']) {
      await page.goto(`/chat/${id}`);
      await expect(page.getByText(/^Sample conversation for the preview/)).toBeVisible();
    }
  });

  test('at 320 px nothing overflows', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/chat');
    await expect(page.getByRole('navigation', { name: 'Conversations' })).toBeVisible();
    expect(
      await page.evaluate(() =>
        [...document.querySelectorAll('header, aside, nav')].every(
          (element) => element.scrollWidth <= element.clientWidth + 1,
        ),
      ),
    ).toBe(true);
  });

  for (const id of [liveChat.id, 'meduzellar-news', 'meduzellar-ai']) {
    test(`no horizontal overflow on /chat/${id}`, async ({ page }) => {
      await page.goto(`/chat/${id}`);
      // The conversation's heading; the phone account sheet has an h2 of its own.
      await expect(page.locator('#chat-main h2')).toBeVisible();
      const overflow = await page.evaluate(() =>
        [...document.querySelectorAll('main, aside, header, section')].some(
          (element) => element.scrollWidth > element.clientWidth + 1,
        ),
      );
      expect(overflow).toBe(false);
    });
  }

  test('the account menu signs out for real', async ({ page }) => {
    let signedOut = false;
    await mockApi(page, {
      'DELETE sessions/current': () => ((signedOut = true), { status: 204 }),
    });
    await page.goto('/chat');
    await page.getByRole('button', { name: 'Account' }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(signedOut).toBe(true);
  });
});

for (const scheme of ['light', 'dark', 'midnight'] as const) {
  for (const id of [
    '',
    `/${liveChat.id}`,
    '/meduzellar-team',
    '/meduzellar-news',
    '/meduzellar-ai',
  ]) {
    test(`/chat${id} has no WCAG A/AA violations (${scheme})`, async ({ page, context }) => {
      await signIn(context, 'active');
      await setColorScheme(page, scheme);
      await page.goto(`/chat${id}`);
      // On phones an open conversation hides the list (and its "Chats" heading).
      await expect(page.getByRole('heading', { level: id ? 2 : 1 }).first()).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(
        results.violations.map(
          ({ id: rule, impact, nodes }) =>
            `${rule} [${impact}] ×${nodes.length}: ${nodes[0]?.target.join(' ')}`,
        ),
      ).toEqual([]);
    });
  }
}

/**
 * Chats search finds people too (MA-DEC-027). People come from the mocked
 * GET messenger/people (e2e/fixtures.ts `directory`); ranking, privacy and real accounts are
 * proven by the API integration tests and the two-user run against the real stack.
 */
test.describe('people search in Chats', () => {
  test.beforeEach(async ({ context }) => signIn(context, 'active'));

  const field = (page: Page) => page.getByLabel('Search conversations');
  const people = (page: Page) => page.getByTestId('person-result');
  const peopleSection = (page: Page) => page.getByRole('region', { name: 'People' });

  test('one letter suggests people; case and script do not matter', async ({ page }) => {
    await page.goto('/chat');
    await field(page).fill('T');
    await expect(people(page).filter({ hasText: 'Tiko Hakobyan' })).toBeVisible();
    await expect(people(page).filter({ hasText: '@tiko' })).toBeVisible();
    for (const [typed, name] of [
      ['TIKO', 'Tiko Hakobyan'],
      ['@tIkO', 'Tiko Hakobyan'],
      ['ՏԻԳ', 'Տիգրան Մարտիրոսյան'],
      ['тиг', 'Тигран Петров'],
    ]) {
      await field(page).fill(typed!);
      await expect(people(page).filter({ hasText: name! })).toBeVisible();
    }
  });

  test('existing chats and new people are separate; clearing restores the list', async ({
    page,
  }) => {
    await page.goto('/chat');
    await field(page).fill('arman');
    const chats = page.getByRole('region', { name: 'Chats' });
    await expect(chats.getByRole('link', { name: /Arman Grigoryan/ })).toBeVisible();
    // Arman already has a chat, so he is not offered again as a new person.
    await expect(peopleSection(page).getByText('No users found.')).toBeVisible();
    await expect(people(page)).toHaveCount(0);
    await field(page).fill('');
    await expect(page.getByTestId('search-results')).toHaveCount(0);
    // The whole list again: the real chat and the seven samples.
    await expect(
      page.getByRole('navigation', { name: 'Conversations' }).getByRole('link'),
    ).toHaveCount(8);
  });

  test('choosing a person opens the private chat, by account id, without creating on sight', async ({
    page,
  }) => {
    const created: unknown[] = [];
    await page.route('**/api/v1/conversations', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      created.push(route.request().postDataJSON());
      return route.fulfill({
        json: {
          conversation: {
            id: '0193a000-0000-7000-8000-0000000000c2',
            kind: 'private',
            peer: {
              accountId: '0193a000-0000-7000-8000-0000000000a2',
              username: 'tiko',
              displayName: 'Tiko Hakobyan',
              online: false,
              lastSeenAt: null,
            },
            lastSequence: 0,
            lastMessageAt: null,
            delivered: 0,
            read: 0,
            peerDelivered: 0,
            peerRead: 0,
            unread: 0,
            lastMessage: null,
            blockedByMe: false,
            canSend: true,
          },
        },
      });
    });
    await page.goto('/chat');
    await field(page).fill('ti');
    await expect(people(page).first()).toBeVisible();
    expect(created, 'search results alone create nothing').toEqual([]);
    await people(page).filter({ hasText: 'Tiko Hakobyan' }).click();
    await expect(page).toHaveURL(/\/chat\/0193a000-0000-7000-8000-0000000000c2$/);
    expect(created).toEqual([{ peerAccountId: '0193a000-0000-7000-8000-0000000000a2' }]);
  });

  test('typing fast sends few requests and never shows an older answer', async ({ page }) => {
    const asked: string[] = [];
    await page.route('**/api/v1/messenger/people?*', async (route) => {
      const q = new URL(route.request().url()).searchParams.get('q') ?? '';
      asked.push(q);
      // The first answer is slow and would be wrong for what is typed later.
      if (q === 't') await new Promise((resolve) => setTimeout(resolve, 1500));
      const items =
        q === 't'
          ? [
              {
                accountId: '0193a000-0000-7000-8000-0000000000a9',
                username: 'stale',
                displayName: 'Stale Answer',
              },
            ]
          : [
              {
                accountId: '0193a000-0000-7000-8000-0000000000a3',
                username: 'tigran_m',
                displayName: 'Տիգրան Մարտիրոսյան',
              },
            ];
      await route.fulfill({ json: { items, nextCursor: null } }).catch(() => undefined);
    });
    await page.goto('/chat');
    await field(page).pressSequentially('t');
    await page.waitForTimeout(400);
    await field(page).pressSequentially('igran', { delay: 40 });
    await expect(people(page).filter({ hasText: 'Տիգրան' })).toBeVisible();
    await page.waitForTimeout(1600);
    await expect(people(page).filter({ hasText: 'Stale Answer' })).toHaveCount(0);
    await expect(people(page).filter({ hasText: 'Տիգրան' })).toBeVisible();
    expect(asked.length, `requests: ${asked.join(', ')}`).toBeLessThanOrEqual(3);
  });

  test('shows when search is unavailable or rate-limited', async ({ page }) => {
    let status = 400;
    await page.route('**/api/v1/messenger/people?*', (route) =>
      route.fulfill({ status, json: { error: { code: 'VALIDATION_FAILED' } } }),
    );
    await page.goto('/chat');
    await field(page).fill('ti');
    await expect(peopleSection(page).getByText('Search temporarily unavailable.')).toBeVisible();
    status = 429;
    await field(page).fill('tik');
    await expect(peopleSection(page).getByText(/Too many searches/)).toBeVisible();
  });

  test('search results have no WCAG A/AA violations', async ({ page }) => {
    await page.goto('/chat');
    await field(page).fill('ti');
    await expect(people(page).first()).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations.map(({ id, nodes }) => `${id} ×${nodes.length}`)).toEqual([]);
  });
});

test.describe('Light ambience (MA-DEC-030)', () => {
  const ambience = (page: Page) =>
    page
      .locator('[data-theme]:not(html)')
      .first()
      .evaluate((app) => {
        const layer = getComputedStyle(app, '::before');
        const waves = getComputedStyle(app, '::after');
        return { content: layer.content, light: layer.animationName, waves: waves.animationName };
      });

  test('Light drifts slowly; reduced motion holds it still', async ({ page, context }) => {
    await signIn(context, 'active');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/chat');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    const moving = await ambience(page);
    expect(moving.content).not.toBe('none');
    expect(moving.light).toContain('lux-light');

    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    expect((await ambience(page)).light).toBe('none');
    expect((await ambience(page)).waves).toBe('none');
  });

  for (const scheme of ['dark', 'midnight'] as const) {
    test(`${scheme} has no ambience layers`, async ({ page, context }) => {
      await signIn(context, 'active');
      await setColorScheme(page, scheme);
      await page.goto('/chat');
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      expect((await ambience(page)).content).toBe('none');
    });
  }
});
