/* global document, window, localStorage, crypto, Event */
// Sharing posts, finding people and Network notices in a real browser. Nothing is mocked.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { account, api, headers, launch, ok, shots, sleep, steps, WEB } from './lib.mjs';

const { step, finish } = steps();
const problems = [];
const browser = await launch();
const tag = Math.random().toString(36).slice(2, 7);
const [A, B, C, D] = [
  await account(browser, `Ann${tag}`),
  await account(browser, `Ben${tag}`),
  await account(browser, `Cleo${tag}`),
  await account(browser, `Dan${tag}`),
];
for (const who of [A, B, C, D])
  await who.ctx.setExtraHTTPHeaders({ 'x-forwarded-for': who.ctx.ip });

async function open(who, size = { width: 1280, height: 860 }) {
  const page = await who.ctx.newPage();
  await page.setViewportSize(size);
  page.setDefaultTimeout(12000);
  page.on('pageerror', (error) => problems.push(`${who.name}: ${error.message}`));
  return page;
}
const shot = (page, name) => page.screenshot({ path: join(shots, `${name}.png`) });
const publish = (who, text, visibility = 'Public') =>
  ok(who.ctx, 'POST', 'network/feed/posts', { requestId: crypto.randomUUID(), text, visibility });
const change = async (who, post, method, data) => {
  const res = await who.ctx.request.fetch(`${WEB}/api/v1/network/feed/posts/${post.id}`, {
    method,
    headers: { ...headers(who.ctx.ip), 'If-Match': `"${post.version}"` },
    ...(data ? { data } : {}),
  });
  assert.ok(res.status() < 300, `${method} ${res.status()}`);
  return { ...post, version: (await res.json()).version };
};
const conversationsOf = async (who) => (await ok(who.ctx, 'GET', 'conversations')).items;
const conversationWith = async (who, peer) =>
  (await conversationsOf(who)).find((item) => item.peer.accountId === peer.id)?.id;
const postMessages = async (who, peer) =>
  (
    await ok(
      who.ctx,
      'GET',
      `conversations/${await conversationWith(who, peer)}/messages?limit=100`,
    )
  ).items.filter((message) => message.kind === 'post');
/** What a person returning to the tab causes. */
const refocus = (page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));
const openPost = async (page, post) => {
  await page.goto(`/network#${post.id}`);
  await page.getByRole('article', { name: 'Linked Feed post' }).waitFor();
};
const dialogOf = (page) => page.getByRole('dialog', { name: 'Send post' });
const pick = async (page, name) => {
  await dialogOf(page).getByRole('searchbox', { name: 'Search people' }).fill(name);
  await dialogOf(page)
    .getByRole('button', { name: new RegExp(name) })
    .and(page.locator('[aria-pressed]'))
    .click();
};
const sendButton = (page) => dialogOf(page).getByRole('button', { name: 'Send', exact: true });
const cards = (page) => page.getByTestId('shared-post');

let post = await publish(A, `Ann ${tag} launches a new portfolio`);
const b = await open(B);
const c = await open(C);
const d = await open(D);

await step('S01 Share opens a dialog; opening, choosing and Escape send nothing', async () => {
  await openPost(b, post);
  await b.getByTestId('share-post').click();
  await dialogOf(b).waitFor();
  await pick(b, C.name);
  await b.keyboard.press('Escape');
  await dialogOf(b).waitFor({ state: 'hidden' });
  assert.equal(await b.evaluate(() => document.activeElement?.dataset.testid), 'share-post');
  assert.equal((await conversationsOf(B)).length, 0, 'no conversation was created');
});
await step(
  'S02 one post goes to two chosen people with a note (double click sends once)',
  async () => {
    await b.getByTestId('share-post').click();
    await pick(b, C.name);
    await pick(b, D.name);
    await dialogOf(b).getByRole('textbox', { name: 'Message (optional)' }).fill('have a look');
    await shot(b, 'S02-dialog');
    await sendButton(b).dblclick();
    await dialogOf(b).getByRole('status').nth(1).waitFor();
    await dialogOf(b).getByRole('button', { name: 'Done' }).click();
    for (const who of [C, D]) assert.equal((await postMessages(B, who)).length, 1);
  },
);
await step('S03 the recipient sees author, excerpt and note; Open post and Back work', async () => {
  await c.goto(`/chat/${await conversationWith(C, B)}`);
  const card = cards(c).first();
  await card.getByText('launches a new portfolio').waitFor();
  await card.getByText(A.name).waitFor();
  await c.getByText('have a look').first().waitFor();
  await shot(c, 'S03-card');
  await card.getByRole('link', { name: 'Open post' }).click();
  await c.getByRole('article', { name: 'Linked Feed post' }).waitFor();
  await c.reload();
  await c.getByRole('article', { name: 'Linked Feed post' }).waitFor();
  await c.goBack();
  await c.waitForURL(/\/chat\//);
  await cards(c).first().getByText('launches a new portfolio').waitFor();
});
await step('S04 an edit shows the current text; a deletion removes the content', async () => {
  post = await change(A, post, 'PATCH', { text: `Ann ${tag} moved the launch` });
  await refocus(c);
  await cards(c).first().getByText('moved the launch').waitFor();
  await cards(c).first().getByText('Edited').waitFor();
  await change(A, post, 'DELETE');
  await refocus(c);
  await c.getByText('This post isn’t available.').waitFor();
  assert.equal(await c.getByText('moved the launch').count(), 0);
  await c.reload();
  await c.getByText('This post isn’t available.').waitFor();
});
let limited;
await step('S05 sharing grants no access: a non-follower sees nothing of the post', async () => {
  for (const who of [B, C]) await ok(who.ctx, 'POST', `network/relationships/${A.id}/follow`, {});
  limited = await publish(A, `Ann ${tag} followers only news`, 'Followers');
  await openPost(b, limited);
  await b.getByTestId('share-post').click();
  await pick(b, C.name);
  await pick(b, D.name);
  await sendButton(b).click();
  await dialogOf(b).getByRole('button', { name: 'Done' }).click();
  await c.reload();
  await cards(c).filter({ hasText: 'followers only news' }).waitFor();
  await d.goto(`/chat/${await conversationWith(D, B)}`);
  await d.getByText('This post isn’t available.').first().waitFor();
  assert.equal(await d.getByText('followers only news').count(), 0);
});
await step('S06 the author blocking a reader takes the preview away on screen', async () => {
  await ok(A.ctx, 'POST', 'messenger/blocks', { accountId: C.id });
  await refocus(c);
  await cards(c).filter({ hasText: 'followers only news' }).waitFor({ state: 'detached' });
  await api(A.ctx, 'DELETE', `messenger/blocks/${C.id}`);
});
await step('S07 partial failure is shown per person; retry sends only the failed one', async () => {
  const open = await publish(A, `Ann ${tag} second public post`);
  await openPost(b, open);
  await b.getByTestId('share-post').click();
  await pick(b, C.name);
  await pick(b, D.name);
  await ok(C.ctx, 'POST', 'messenger/restrictions', { accountId: B.id });
  const before = (await postMessages(B, D)).length;
  await sendButton(b).click();
  await dialogOf(b).getByText('Can’t send to this person.').waitFor();
  await shot(b, 'S07-partial');
  await api(C.ctx, 'DELETE', `messenger/restrictions/${B.id}`);
  await dialogOf(b).getByRole('button', { name: 'Retry failed' }).click();
  await dialogOf(b).getByRole('button', { name: 'Done' }).click();
  assert.equal((await postMessages(B, D)).length, before + 1, 'not sent twice');
  assert.equal((await postMessages(B, C)).length, 3);
});
await step('S08 a restricted person is not offered as a recipient', async () => {
  await ok(C.ctx, 'POST', 'messenger/restrictions', { accountId: B.id });
  await b.getByTestId('share-post').click();
  await dialogOf(b).getByRole('searchbox', { name: 'Search people' }).fill(C.name);
  await dialogOf(b).getByText('Nobody found.').waitFor();
  await b.keyboard.press('Escape');
  await api(C.ctx, 'DELETE', `messenger/restrictions/${B.id}`);
});
await step('S09 an "Only Me" post offers no sharing', async () => {
  const own = await publish(B, `Ben ${tag} private note`, 'Only Me');
  await openPost(b, own);
  assert.equal(await b.getByTestId('share-post').count(), 0);
});
await step(
  'S10 Discover finds real members apart from the samples and opens a profile',
  async () => {
    await b.goto('/network/discover');
    await b.locator('input[type="search"]:visible').fill(A.name);
    const members = b.getByRole('region', { name: 'Meduzellar members' });
    await members.getByTestId('author-byline').filter({ hasText: A.name }).click();
    await b.waitForURL(new RegExp(A.id));
  },
);
await step('S11 the follow appears as a notice and can be marked read', async () => {
  const a = await open(A);
  await a.goto('/notifications');
  const notices = a.getByTestId('network-notices');
  await notices.getByText('started following you').first().waitFor();
  await shot(a, 'S11-notices');
  await notices.getByRole('button', { name: 'Mark these as read' }).click();
  await notices.getByRole('button', { name: 'Mark these as read' }).waitFor({ state: 'detached' });
  await a.close();
});
for (const theme of ['light', 'dark', 'midnight']) {
  for (const [device, size] of [
    ['desktop', { width: 1280, height: 860 }],
    ['mobile', { width: 390, height: 844 }],
  ]) {
    await step(`S12 ${theme} ${device}: card and dialog fit the screen`, async () => {
      await c.setViewportSize(size);
      await c.goto(`/chat/${await conversationWith(C, B)}`);
      await c.evaluate((value) => localStorage.setItem('welcome-theme', value), theme);
      await c.reload();
      await cards(c).last().getByText('second public post').waitFor();
      const overflow = () =>
        c.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok((await overflow()) <= 0, 'chat overflows');
      await shot(c, `S12-card-${theme}-${device}`);
      await cards(c).last().getByRole('link', { name: 'Open post' }).click();
      await c.getByTestId('share-post').click();
      await dialogOf(c).getByRole('searchbox', { name: 'Search people' }).waitFor();
      const box = await dialogOf(c).boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= size.width + 1, 'dialog overflows');
      await sleep(300);
      await shot(c, `S12-dialog-${theme}-${device}`);
      await c.keyboard.press('Escape');
    });
  }
}
await step('S13 a card catches up after the connection was lost', async () => {
  const fresh = await publish(A, `Ann ${tag} offline story`);
  await ok(B.ctx, 'POST', 'network/shares', {
    shareId: crypto.randomUUID(),
    postId: fresh.id,
    recipients: [C.id],
  });
  await c.setViewportSize({ width: 1280, height: 860 });
  await c.goto(`/chat/${await conversationWith(C, B)}`);
  await cards(c).filter({ hasText: 'offline story' }).waitFor();
  await C.ctx.setOffline(true);
  await change(A, fresh, 'PATCH', { text: `Ann ${tag} rewritten meanwhile` });
  await C.ctx.setOffline(false);
  await cards(c).filter({ hasText: 'rewritten meanwhile' }).waitFor({ timeout: 45000 });
  assert.equal(await cards(c).filter({ hasText: 'offline story' }).count(), 0);
});
await step('S14 the Network consent is its own checkbox and takes effect', async () => {
  const status = (await ok(C.ctx, 'GET', 'network/taxonomy')).statuses[0].code;
  const save = async (data) => {
    const { version } = await ok(C.ctx, 'GET', 'network/me/profile');
    const res = await C.ctx.request.fetch(`${WEB}/api/v1/network/me/profile`, {
      method: 'PATCH',
      headers: { ...headers(C.ctx.ip), 'If-Match': String(version) },
      data,
    });
    assert.ok(res.status() < 300, `profile ${res.status()}`);
  };
  await save({ status });
  await ok(C.ctx, 'POST', 'network/me/profile/onboarding', { action: 'complete' });
  const title = async () => (await ok(A.ctx, 'GET', `network/people/${C.id}`)).title;
  assert.equal(await title(), null);
  await c.goto('/onboarding');
  await c
    .getByRole('checkbox', { name: 'Show them on my Network profile and next to my posts' })
    .check({ force: true });
  await shot(c, 'S14-consent');
  await c.getByRole('button', { name: 'Save profile' }).click();
  await c.waitForURL(/\/home$/);
  assert.ok(await title(), 'shown on Network after opting in');
  const card = (await ok(A.ctx, 'GET', `messenger/people/${C.id}`)).person;
  assert.equal(card.professional, null, 'Messenger consent was not switched on with it');
});
await step('S15 another account in the same browser sees nothing of the first one', async () => {
  await b.goto(`/chat/${await conversationWith(B, C)}`);
  await cards(b).first().waitFor();
  await ok(B.ctx, 'DELETE', 'auth/sessions/current');
  await ok(B.ctx, 'POST', 'auth/sessions', { email: D.email, password: 'correct horse battery' });
  await b.goto('/chat');
  await sleep(1500);
  assert.equal(await b.getByText(C.name).count(), 0, 'no conversation of the previous account');
  assert.equal(await cards(b).count(), 0);
});
await browser.close();
finish(problems);
