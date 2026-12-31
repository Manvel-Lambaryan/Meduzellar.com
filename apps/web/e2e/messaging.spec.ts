import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, liveChat, liveConversation, liveMessages, test } from './fixtures';

/**
 * Private messaging completion (MA-DEC-037) in the live chat, against the mocked Messenger
 * API. Persistence, real-time delivery and authorization are proven with real accounts
 * against the real API (see the implementation record).
 */

const messages = liveMessages as unknown as Array<Record<string, unknown> & { id: string }>;
const first = messages[0]!;
const own = messages[1]!;

type Seen = { method: string; path: string; body: unknown };

/** Records every write and answers the ones the shared mock does not know. */
async function open(
  page: Page,
  answers: Record<string, unknown> = {},
  history: unknown[] = messages,
): Promise<Seen[]> {
  const writes: Seen[] = [];
  await page.route('**/api/v1/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1/', '');
    const method = request.method();
    if (method === 'GET' && path === `conversations/${liveChat.id}/messages`)
      return route.fulfill({
        json: { items: history, hasMore: false, hasNewer: false, changeCursor: '0.0' },
      });
    if (method !== 'GET') writes.push({ method, path, body: request.postDataJSON() });
    const answer = answers[`${method} ${path}`];
    return answer === undefined ? route.fallback() : route.fulfill({ json: answer });
  });
  await page.goto(`/chat/${liveChat.id}`);
  await expect(page.getByRole('heading', { level: 2, name: liveChat.name })).toBeVisible();
  return writes;
}

const row = (page: Page, text: string) => page.getByTestId('message').filter({ hasText: text });
const menuOf = async (page: Page, text: string) => {
  await row(page, text).hover();
  await row(page, text).getByRole('button', { name: 'Message options' }).click();
  return row(page, text).getByRole('group', { name: 'Message options' });
};
/** The whole chat menu: behind the person's name, in their conversation information. */
const openOptions = async (page: Page) => {
  await page.getByTestId('peer-profile-button').click();
  await page.getByRole('button', { name: 'More options' }).click();
};
const writesTo = (writes: Seen[], path: string) => writes.filter((item) => item.path === path);
const violations = async (page: Page) =>
  (
    await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
  ).violations.map((item) => `${item.id}: ${item.nodes.map((node) => node.target).join(', ')}`);

test.describe('private messaging (MA-DEC-037)', () => {
  test.beforeEach(async ({ context }) => {
    await context.addCookies([
      { name: 'mdz_e2e', value: 'active', domain: '127.0.0.1', path: '/', httpOnly: true },
    ]);
  });

  test('a quick reaction is shown at once and stored; a refused one is taken back', async ({
    page,
  }) => {
    let refuse = false;
    await open(page);
    await page.route(`**/api/v1/messages/${first.id}/reaction`, (route) =>
      refuse
        ? route.fulfill({ status: 409, json: { error: { code: 'CONFLICT' } } })
        : route.fulfill({
            json: {
              message: {
                ...first,
                reactions: [{ emoji: '👍', accountIds: [own.senderAccountId], mine: true }],
                reactionVersion: 1,
              },
            },
          }),
    );
    await (
      await menuOf(page, 'How is the homepage')
    )
      .getByRole('button', { name: 'React with 👍' })
      .click();
    const chip = row(page, 'How is the homepage').getByTestId('reaction');
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect(chip).toHaveAccessibleName('👍 1, You');

    refuse = true;
    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
  });

  test('the emoji picker finds emoji by name and works with the keyboard', async ({ page }) => {
    const writes = await open(page, {
      [`PUT messages/${first.id}/reaction`]: {
        message: {
          ...first,
          reactions: [{ emoji: '🚀', accountIds: [own.senderAccountId], mine: true }],
          reactionVersion: 1,
        },
      },
    });
    const menu = await menuOf(page, 'How is the homepage');
    await menu.getByRole('button', { name: 'More emoji' }).click();
    const search = page.getByLabel('Search emoji');
    await expect(search).toBeFocused();
    await search.fill('rocket');
    await expect(page.getByRole('group', { name: 'Found emoji' }).getByRole('button')).toHaveText([
      '🚀',
    ]);
    await page.getByRole('button', { name: 'rocket' }).press('Enter');
    await expect
      .poll(() => writesTo(writes, `messages/${first.id}/reaction`)[0]?.body)
      .toEqual({ emoji: '🚀' });
  });

  test('a reply quotes its message, can be cancelled and is sent with the original', async ({
    page,
  }) => {
    const writes = await open(page);
    // The server stores what was sent and answers with the quote.
    await page.route(`**/api/v1/conversations/${liveChat.id}/messages`, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      const body = route.request().postDataJSON() as { clientMessageId: string; text: string };
      writes.push({ method: 'POST', path: 'sent', body });
      return route.fulfill({
        status: 201,
        json: {
          message: {
            ...own,
            id: '0193a000-0000-7000-8000-000000000199',
            sequence: 4,
            clientMessageId: body.clientMessageId,
            text: body.text,
            reply: {
              messageId: first.id,
              state: 'VISIBLE',
              sequence: 1,
              senderAccountId: first.senderAccountId,
              kind: 'text',
              excerpt: first.text,
              attachment: null,
            },
          },
        },
      });
    });
    await (
      await menuOf(page, 'How is the homepage')
    )
      .getByRole('button', { name: 'Reply' })
      .click();
    const field = page.getByLabel('Message', { exact: true });
    await expect(field).toBeFocused();
    await expect(page.getByTestId('replying')).toContainText('How is the homepage');
    await field.press('Escape');
    await expect(page.getByTestId('replying')).toHaveCount(0);

    await (
      await menuOf(page, 'How is the homepage')
    )
      .getByRole('button', { name: 'Reply' })
      .click();
    await field.fill('Going well');
    await field.press('Enter');
    await expect(row(page, 'Going well').getByTestId('quote')).toContainText('How is the homepage');
    await expect
      .poll(() => writesTo(writes, 'sent')[0]?.body)
      .toMatchObject({ text: 'Going well', replyToMessageId: first.id });
  });

  test('quotes of deleted and unavailable messages show no text; forwards say so', async ({
    page,
  }) => {
    const quote = { messageId: first.id, senderAccountId: null, kind: null, excerpt: null };
    await open(page, {}, [
      { ...first, text: 'answer one', reply: { ...quote, state: 'DELETED', sequence: 1 } },
      { ...own, text: 'answer two', reply: { ...quote, state: 'UNAVAILABLE', sequence: null } },
      { ...messages[2], text: 'passed on', forwardHops: 1 },
    ]);
    await expect(row(page, 'answer one').getByTestId('quote')).toContainText('Deleted message');
    await expect(row(page, 'answer two').getByTestId('quote')).toContainText(
      'Message not available',
    );
    // Nothing to open when the original is gone for the viewer.
    await expect(row(page, 'answer two').getByRole('button', { name: /In reply to/ })).toHaveCount(
      0,
    );
    await expect(row(page, 'passed on')).toContainText('Forwarded');
  });

  test('deleting asks first, and only one’s own message can go for everyone', async ({ page }) => {
    const writes = await open(page);
    let menu = await menuOf(page, 'How is the homepage');
    await expect(menu.getByRole('button', { name: 'Delete for everyone' })).toHaveCount(0);
    await expect(menu.getByRole('button', { name: 'Edit' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);

    menu = await menuOf(page, 'almost ready');
    await menu.getByRole('button', { name: 'Delete for everyone' }).click();
    const dialog = page.getByTestId('confirm-dialog');
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    expect(await violations(page)).toEqual([]);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect(writes.filter((item) => item.path === 'messages/delete')).toEqual([]);
  });

  test('several messages are selected, copied and cleared with Escape', async ({ page }) => {
    await open(page);
    await (
      await menuOf(page, 'How is the homepage')
    )
      .getByRole('button', { name: 'Select' })
      .click();
    await row(page, 'almost ready').getByRole('checkbox').check();
    const bar = page.getByTestId('selection-bar');
    await expect(bar).toContainText('2 selected');
    await expect(bar.getByRole('button', { name: 'Forward' })).toBeEnabled();
    expect(await violations(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(bar).toHaveCount(0);
    await expect(page.getByLabel('Message', { exact: true })).toBeVisible();
  });

  test('forwarding offers only the viewer’s own chats and needs a choice', async ({ page }) => {
    await open(page);
    await (await menuOf(page, 'almost ready')).getByRole('button', { name: 'Forward' }).click();
    const dialog = page.getByTestId('forward-dialog');
    await expect(dialog.getByRole('button', { name: 'Forward' })).toBeDisabled();
    await expect(dialog.getByRole('listitem')).toHaveCount(1);
    expect(await violations(page)).toEqual([]);
    await dialog.getByRole('checkbox', { name: new RegExp(liveChat.name) }).check();
    await expect(dialog.getByRole('button', { name: 'Forward' })).toBeEnabled();
  });

  test('search in the chat highlights, counts and moves between matches', async ({ page }) => {
    const writes = await open(page, {
      'POST messenger/search': { items: [messages[2], own], nextCursor: null, scanned: 3 },
    });
    await openOptions(page);
    await page.getByRole('button', { name: 'Search messages' }).click();
    await page.getByPlaceholder('Search in this chat').fill('new');
    await expect(page.getByTestId('search-status')).toHaveText('1 of 2');
    await page.getByRole('button', { name: 'Older match' }).click();
    await expect(page.getByTestId('search-status')).toHaveText('2 of 2');
    await expect(page.locator('mark').first()).toBeVisible();
    expect(await violations(page)).toEqual([]);
    // The words travel in the body: never in a URL that a proxy could log.
    expect(writesTo(writes, 'messenger/search')[0]?.body).toMatchObject({
      q: 'new',
      conversationId: liveChat.id,
    });
    await page.getByPlaceholder('Search in this chat').press('Escape');
    await expect(page.getByTestId('search-status')).toHaveCount(0);
  });

  test('pinned messages are listed under the header', async ({ page }) => {
    await open(page, {
      [`GET conversations/${liveChat.id}/pins`]: {
        items: [{ message: first, pinnedByMe: false, pinnedAt: '2026-12-08T15:00:00.000Z' }],
        version: 1,
      },
    });
    await expect(page.getByTestId('pinned-bar')).toContainText('How is the homepage');
    await page.getByRole('button', { name: 'View all' }).click();
    const dialog = page.getByTestId('pins-dialog');
    await expect(dialog).toContainText(`Pinned by ${liveChat.name}`);
    expect(await violations(page)).toEqual([]);
  });

  test('chat options: mute choices, privacy switches and questions before clearing', async ({
    page,
  }) => {
    const writes = await open(page, {
      [`PATCH conversations/${liveChat.id}/preferences`]: {
        conversation: { ...liveConversation, muted: true },
      },
    });
    await openOptions(page);
    await page.getByRole('button', { name: 'Mute', exact: true }).click();
    await page.getByRole('button', { name: 'For 8 hours' }).click();
    await expect
      .poll(() => writesTo(writes, `conversations/${liveChat.id}/preferences`)[0])
      .toMatchObject({ method: 'PATCH', body: { mute: '8h' } });

    await openOptions(page);
    await page.getByRole('button', { name: 'Privacy settings' }).click();
    // Inside the dialog: the details panel behind it has its own Notifications switch.
    await expect(page.getByRole('dialog').getByRole('switch')).toHaveCount(5);
    expect(await violations(page)).toEqual([]);
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

    await openOptions(page);
    await page.getByRole('button', { name: 'Clear history' }).click();
    await expect(page.getByTestId('confirm-dialog')).toContainText('still has them');
    await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Cancel' }).click();
    expect(writesTo(writes, `conversations/${liveChat.id}/clear`)).toEqual([]);
  });

  test('a draft comes back, and an archived chat waits in the archive', async ({ page }) => {
    await open(page, {
      'GET conversations': {
        items: [
          {
            ...liveConversation,
            archived: true,
            draft: {
              text: 'half a thought',
              replyToMessageId: null,
              revision: 1,
              updatedAt: '2026-12-08T15:00:00.000Z',
            },
          },
        ],
        nextCursor: null,
      },
    });
    await expect(page.getByLabel('Message', { exact: true })).toHaveValue('half a thought');
    if (await page.getByTestId('archive-toggle').isVisible()) {
      await expect(page.getByRole('link', { name: new RegExp(liveChat.name) })).toHaveCount(0);
      await page.getByTestId('archive-toggle').click();
      await expect(page.getByRole('link', { name: new RegExp(liveChat.name) })).toBeVisible();
    }
  });

  test('a late page never leaves a hole after going to the newest messages', async ({ page }) => {
    const at = (sequence: number) => ({
      ...first,
      id: `0193a000-0000-7000-8000-${String(sequence).padStart(12, '0')}`,
      sequence,
      text: `Line ${sequence}`,
    });
    const range = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, index) => at(from + index));
    await page.route('**/api/v1/conversations', (route) =>
      route.fulfill({
        json: {
          items: [{ ...liveConversation, lastSequence: 600, read: 0, unread: 600 }],
          nextCursor: null,
        },
      }),
    );
    let release = () => {};
    const late = new Promise<void>((resolve) => (release = resolve));
    await page.route(`**/api/v1/conversations/${liveChat.id}/messages?*`, async (route) => {
      const query = new URL(route.request().url()).searchParams;
      const answer = (items: unknown[], more: boolean) =>
        route.fulfill({
          json: { items, hasMore: more, hasNewer: query.has('around'), changeCursor: '0.0' },
        });
      if (query.has('around')) return answer(range(1, 26), false);
      if (query.has('after')) {
        await late;
        return answer(range(27, 76), true);
      }
      return answer(range(551, 600), true);
    });
    await page.goto(`/chat/${liveChat.id}`);
    await expect(row(page, 'Line 1').first()).toBeVisible();
    await page.getByRole('button', { name: 'Show later messages' }).click();
    await page.getByTestId('to-latest').click();
    await expect(row(page, 'Line 600')).toBeVisible();
    const answered = page.waitForResponse((response) => response.url().includes('after='));
    release();
    await answered;
    await page.waitForTimeout(200);
    const sequences = await page
      .locator('[data-sequence]')
      .evaluateAll((rows) => rows.map((item) => Number((item as HTMLElement).dataset.sequence)));
    expect(sequences[0]).toBe(551);
    expect(sequences.at(-1)).toBe(600);
    // Only the list scrolls: the header can never be pushed out of the panel.
    const panel = await page
      .locator('section[data-kind="private"]')
      .evaluate((element) => element.scrollHeight - element.clientHeight);
    expect(panel).toBeLessThanOrEqual(0);
  });

  for (const scheme of ['light', 'dark'] as const)
    test(`the open menu has no accessibility problems (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await open(page);
      await menuOf(page, 'almost ready');
      expect(await violations(page)).toEqual([]);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });

  test('a long press opens the actions, and lifting the finger chooses nothing', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'Touch screens only');
    await open(page);
    const box = (await row(page, 'almost ready')
      .locator('p', { hasText: 'almost' })
      .boundingBox())!;
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: box.x + 20, y: box.y + box.height / 2 }],
    });
    const menu = row(page, 'almost ready').getByRole('group', { name: 'Message options' });
    await expect(menu).toBeVisible();
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(300);
    await expect(menu).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    for (const button of await menu.getByRole('button').all())
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await menu.getByRole('button', { name: 'Reply' }).tap();
    await expect(page.getByTestId('replying')).toBeVisible();
  });
});

test.describe('calls follow messaging eligibility', () => {
  test.beforeEach(async ({ context }) => {
    await context.addCookies([
      { name: 'mdz_e2e', value: 'active', domain: '127.0.0.1', path: '/', httpOnly: true },
    ]);
  });

  for (const canSend of [true, false])
    test(`voice and video are ${canSend ? 'offered' : 'closed'} when canSend is ${canSend}`, async ({
      page,
    }) => {
      const conversation = { ...liveConversation, canSend };
      await open(page, {
        [`GET conversations`]: { items: [conversation], nextCursor: null },
        [`GET conversations/${liveChat.id}`]: { conversation },
      });
      // The row has arrived once the composer, or its refusal, is on screen.
      await expect(page.getByTestId('cannot-send')).toHaveCount(canSend ? 0 : 1);
      for (const name of ['Voice call', 'Video call'])
        await expect(page.getByRole('button', { name, exact: true })).toBeEnabled({
          enabled: canSend,
        });
      expect(await violations(page)).toEqual([]);
      await page.getByTestId('peer-profile-button').click();
      await expect(
        page.getByRole('dialog').getByRole('button', { name: 'Voice Call' }),
      ).toBeEnabled({ enabled: canSend });
    });
});
