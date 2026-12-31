// The journeys network.mjs and sharing.mjs do not walk: every relationship button, what a block
// and a restriction take away, failures, recovery and sessions. Real browser, nothing mocked.
/* global document, window, crypto, Event */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { account, api, headers, launch, ok, shots, sleep, steps, WEB } from './lib.mjs';

const { step, finish } = steps();
const problems = [];
const browser = await launch();
const tag = Math.random().toString(36).slice(2, 7);
const [A, B, C, E] = [
  await account(browser, `Ada${tag}`),
  await account(browser, `Bea${tag}`),
  await account(browser, `Cyd${tag}`),
  await account(browser, `Eli${tag}`),
];
for (const who of [A, B, C, E])
  await who.ctx.setExtraHTTPHeaders({ 'x-forwarded-for': who.ctx.ip });

async function open(who, size = { width: 1280, height: 860 }) {
  const page = await who.ctx.newPage();
  await page.setViewportSize(size);
  page.setDefaultTimeout(12000);
  page.on('pageerror', (error) => problems.push(`${who.name}: ${error.message}`));
  return page;
}
const a = await open(A);
const b = await open(B);
const shot = (page, name) => page.screenshot({ path: join(shots, `${name}.png`) });
const actions = (page) => page.getByRole('group', { name: 'Profile actions' });
const act = (page, name) => actions(page).getByRole('button', { name, exact: true });
const profile = async (page, who) => {
  await page.goto(`/network/profiles/${who.id}`);
  await page.getByRole('heading', { level: 1, name: who.name }).waitFor();
};
const relation = async (who, peer) =>
  (await ok(who.ctx, 'GET', `network/relationships?ids=${peer.id}`)).items[0];
const conversationsWith = async (who, peer) =>
  (await ok(who.ctx, 'GET', 'conversations')).items.filter(
    (item) => item.peer.accountId === peer.id,
  );
const messagesIn = async (who, id) =>
  (await ok(who.ctx, 'GET', `conversations/${id}/messages?limit=100`)).items;
const say = (who, id, text) =>
  ok(who.ctx, 'POST', `conversations/${id}/messages`, {
    clientMessageId: crypto.randomUUID(),
    text,
  });
const composer = (page) => page.locator('[data-composer-field]');
const publish = (who, text, extra = {}) =>
  ok(who.ctx, 'POST', 'network/feed/posts', {
    requestId: crypto.randomUUID(),
    text,
    visibility: 'Public',
    ...extra,
  });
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
let conversation;

await step('J01 Follow and Unfollow from the profile', async () => {
  await profile(a, B);
  await act(a, 'Follow').click();
  await act(a, 'Following').waitFor();
  assert.equal((await relation(A, B)).following, true);
  await act(a, 'Following').click();
  await act(a, 'Follow').waitFor();
  assert.equal((await relation(A, B)).following, false);
});
await step('J02 a request can be cancelled by its sender', async () => {
  await act(a, 'Connect').click();
  await act(a, 'Cancel request').click();
  await act(a, 'Connect').waitFor();
  assert.equal((await relation(A, B)).connection, 'none');
});
await step('J03 a request can be declined by its recipient', async () => {
  await act(a, 'Connect').click();
  await act(a, 'Cancel request').waitFor();
  await profile(b, A);
  await act(b, 'Decline').click();
  await act(b, 'Connect').waitFor();
  assert.equal((await relation(A, B)).connection, 'none');
});
await step('J04 a connection can be removed', async () => {
  await profile(a, B);
  await act(a, 'Connect').click();
  await act(a, 'Cancel request').waitFor();
  await profile(b, A);
  await act(b, 'Accept').click();
  await act(b, 'Remove connection').click();
  await act(b, 'Connect').waitFor();
  assert.equal((await relation(A, B)).connection, 'none');
});
await step('J05 both press Message at once: one conversation', async () => {
  await profile(a, B);
  await profile(b, A);
  await Promise.all([act(a, 'Message').click(), act(b, 'Message').click()]);
  await a.waitForURL(/\/chat\//);
  await b.waitForURL(/\/chat\//);
  conversation = a.url().split('/').pop();
  assert.equal(b.url().split('/').pop(), conversation);
  assert.equal((await conversationsWith(A, B)).length, 1);
});
/** Both call buttons of the header, and the call action of the information dialog. */
const calls = async (page, open) => {
  for (const name of ['Voice call', 'Video call']) {
    const button = page.getByRole('button', { name, exact: true });
    await page.waitForFunction(
      ([label, expected]) =>
        document.querySelector(`button[aria-label="${label}"]`)?.disabled === !expected,
      [name, open],
    );
    assert.equal(await button.isEnabled(), open, name);
  }
  await page.getByTestId('peer-profile-button').click();
  const action = page.getByRole('dialog').getByRole('button', { name: 'Voice Call' });
  assert.equal(await action.isEnabled(), open, 'dialog Voice Call');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
};
await step(
  'J06 a restriction takes away typing, voice, attachments and calls, both ways',
  async () => {
    await composer(b).waitFor();
    await calls(b, true);
    await ok(A.ctx, 'POST', 'messenger/restrictions', { accountId: B.id });
    for (const page of [a, b]) {
      await composer(page).waitFor({ state: 'detached' });
      assert.equal(await page.getByRole('button', { name: 'Attach' }).count(), 0, 'attach');
      assert.equal(await page.getByRole('button', { name: 'Voice message' }).count(), 0, 'voice');
      await calls(page, false);
    }
    await shot(b, 'J06-restricted');
  },
);
await step('J07 the restriction outlives a block and unblock by the same person', async () => {
  await ok(A.ctx, 'POST', 'messenger/blocks', { accountId: B.id });
  await api(A.ctx, 'DELETE', `messenger/blocks/${B.id}`);
  await b.reload();
  await b.getByTestId('peer-profile-button').waitFor();
  await sleep(800);
  assert.equal(await composer(b).count(), 0);
  await calls(b, false);
  await api(A.ctx, 'DELETE', `messenger/restrictions/${B.id}`);
  await composer(b).waitFor();
  // Without a reload: the same open page offers calls again.
  await calls(b, true);
});
await step('J08 reverse block: the other side loses the profile, in every open tab', async () => {
  const second = await open(B);
  await second.goto(`/chat/${conversation}`);
  await composer(second).waitFor();
  await ok(A.ctx, 'POST', 'messenger/blocks', { accountId: B.id });
  for (const page of [b, second]) await composer(page).waitFor({ state: 'detached' });
  await b.goto(`/network/profiles/${A.id}`);
  await b.getByRole('heading', { name: 'This profile isn’t available' }).waitFor();
  await api(A.ctx, 'DELETE', `messenger/blocks/${B.id}`);
  await composer(second).waitFor();
  await second.close();
});
await step('J09 messages sent while offline arrive after reconnecting', async () => {
  await b.goto(`/chat/${conversation}`);
  await composer(b).waitFor();
  await B.ctx.setOffline(true);
  await say(A, conversation, `while away ${tag} one`);
  await say(A, conversation, `while away ${tag} two`);
  await B.ctx.setOffline(false);
  await b.getByText(`while away ${tag} two`).first().waitFor({ timeout: 30000 });
  await b.getByText(`while away ${tag} one`).first().waitFor();
});
await step('J10 a notice missed offline appears, and leads to the profile', async () => {
  await b.goto('/notifications');
  await b.getByRole('heading', { level: 1 }).first().waitFor();
  await B.ctx.setOffline(true);
  await ok(C.ctx, 'POST', `network/relationships/${B.id}/follow`, {});
  await B.ctx.setOffline(false);
  await b.evaluate(() => window.dispatchEvent(new Event('focus')));
  const link = b.getByRole('link', { name: new RegExp(C.name) }).first();
  await link.waitFor({ timeout: 40000 });
  await link.click();
  await b.waitForURL(new RegExp(`/network/profiles/${C.id}$`));
});
await step('J11 withdrawn professional details leave an already open profile', async () => {
  // Not the status named like the section's own heading.
  const status = (await ok(B.ctx, 'GET', 'network/taxonomy')).statuses.find(
    (item) => item.code !== 'professional',
  );
  const consent = async (value) => {
    const own = await ok(B.ctx, 'GET', 'network/me/profile');
    const saved = await B.ctx.request.fetch(`${WEB}/api/v1/network/me/profile`, {
      method: 'PATCH',
      headers: { ...headers(B.ctx.ip), 'If-Match': String(own.version) },
      data: { status: status.code, shareInNetwork: value },
    });
    assert.ok(saved.status() < 300, `profile ${saved.status()}`);
  };
  await consent(true);
  const title = (await ok(A.ctx, 'GET', `network/people/${B.id}`)).title;
  await profile(a, B);
  await a.getByTestId('real-profile').getByText(title).first().waitFor();
  await consent(false);
  await a.evaluate(() => window.dispatchEvent(new Event('online')));
  await a.getByTestId('real-profile').getByText(title).first().waitFor({ state: 'detached' });
});

let post = await publish(C, `Cyd ${tag} opens a studio`);
await step('J12 mobile: repeated Escape closes the share dialog only', async () => {
  await a.setViewportSize({ width: 390, height: 844 });
  await openPost(a, post);
  await a.getByTestId('share-post').click();
  await dialogOf(a).waitFor();
  await a.keyboard.press('Escape');
  await dialogOf(a).waitFor({ state: 'hidden' });
  await a.getByRole('article', { name: 'Linked Feed post' }).waitFor();
  assert.equal(await a.evaluate(() => document.activeElement?.dataset.testid), 'share-post');
  await a.getByTestId('share-post').press('Enter');
  await dialogOf(a).waitFor();
  await a.keyboard.press('Escape');
  await dialogOf(a).waitFor({ state: 'hidden' });
  await a.setViewportSize({ width: 1280, height: 860 });
});
await step('J13 a first share over the limit leaves no conversation; retry delivers', async () => {
  await openPost(a, post);
  await a.getByTestId('share-post').click();
  await pick(a, E.name);
  // Spend the sender's ten-second allowance, then press Send inside the same window.
  let status = 201;
  for (let i = 0; i < 40 && status !== 429; i += 1)
    ({ status } = await api(A.ctx, 'POST', `conversations/${conversation}/messages`, {
      clientMessageId: crypto.randomUUID(),
      text: `filler ${i}`,
    }));
  assert.equal(status, 429);
  await dialogOf(a).getByRole('button', { name: 'Send', exact: true }).click();
  await dialogOf(a).getByText('Too many messages just now. Try again shortly.').waitFor();
  await shot(a, 'J13-rate-limited');
  assert.equal((await conversationsWith(A, E)).length, 0, 'no empty conversation');
  await sleep(10500);
  await dialogOf(a).getByRole('button', { name: 'Retry failed' }).click();
  await dialogOf(a).getByText('Sent', { exact: true }).waitFor();
  const [created] = await conversationsWith(A, E);
  assert.equal((await messagesIn(E, created.id)).length, 1);
});
await step('J14 a shared poll shows its question to the recipient', async () => {
  const poll = await publish(C, `vote ${tag}`, {
    poll: { question: `Which ${tag}?`, options: ['A', 'B'], days: 7, multiple: false },
  });
  const sent = await ok(A.ctx, 'POST', 'network/shares', {
    shareId: crypto.randomUUID(),
    postId: poll.id,
    recipients: [B.id],
  });
  assert.equal(sent.results[0].status, 'sent');
  await b.goto(`/chat/${conversation}`);
  await b.getByText(`Poll: Which ${tag}?`).waitFor();
});
await step('J15 a session that ended sends nothing and asks to sign in', async () => {
  const d = await open(A);
  await openPost(d, post);
  await d.getByTestId('share-post').click();
  await pick(d, C.name);
  await ok(A.ctx, 'DELETE', 'auth/sessions/current');
  await dialogOf(d).getByRole('button', { name: 'Send', exact: true }).click();
  await d.waitForURL(/\/login/, { timeout: 20000 });
  assert.equal((await conversationsWith(C, B)).length, 0);
  assert.equal((await ok(C.ctx, 'GET', 'conversations')).items.length, 0, 'nothing was sent');
});
await browser.close();
finish(problems);
