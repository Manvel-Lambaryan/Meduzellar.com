// Real browser, real web build (next start), two real API instances, PostgreSQL and Redis. Nothing mocked.
/* global document, window, localStorage, crypto, Event */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { account, api, headers, launch, ok, shots, sleep, steps, WEB } from './lib.mjs';

const { step, finish } = steps();
const problems = [];
const browser = await launch();
const A = await account(browser, 'Alice');
const B = await account(browser, 'Bruno');
for (const who of [A, B]) await who.ctx.setExtraHTTPHeaders({ 'x-forwarded-for': who.ctx.ip });

// B shares a professional summary.
const status = (await ok(B.ctx, 'GET', 'network/taxonomy')).statuses[0];
const own = await ok(B.ctx, 'GET', 'network/me/profile');
const saved = await B.ctx.request.fetch(`${WEB}/api/v1/network/me/profile`, {
  method: 'PATCH',
  headers: { ...headers(B.ctx.ip), 'If-Match': String(own.version) },
  data: { status: status.code, shareInNetwork: true },
});
assert.ok(saved.status() < 300, 'profile ' + saved.status());
const title = (await ok(A.ctx, 'GET', `network/people/${B.id}`)).title;
assert.ok(title, 'shared title');
await ok(B.ctx, 'POST', 'network/feed/posts', {
  requestId: crypto.randomUUID(),
  text: 'Bruno public note',
  visibility: 'Public',
});
await ok(A.ctx, 'POST', 'network/feed/posts', {
  requestId: crypto.randomUUID(),
  text: 'Alice public note',
  visibility: 'Public',
});

async function open(who, options = {}) {
  const page = await who.ctx.newPage();
  if (options.size) await page.setViewportSize(options.size);
  page.setDefaultTimeout(12000);
  page.on('pageerror', (error) => problems.push(`${who.name}: ${error.message}`));
  return page;
}
const a = await open(A, { size: { width: 1280, height: 860 } });
const b = await open(B, { size: { width: 1280, height: 860 } });
const actions = (page) => page.getByRole('group', { name: 'Profile actions' });
const act = (page, name) => actions(page).getByRole('button', { name, exact: true });
const shot = (page, name) => page.screenshot({ path: join(shots, `${name}.png`) });
const count = async (who, path) => (await api(who.ctx, 'GET', path)).json.items.length;
const statusOf = async () => (await ok(A.ctx, 'GET', `network/relationships?ids=${B.id}`)).items[0];
let conversation;

await step('01 A opens the real profile of B', async () => {
  await a.goto(`/network/profiles/${B.id}`);
  await a.getByRole('heading', { level: 1, name: 'Bruno' }).waitFor();
  await a.getByTestId('real-profile').getByText(title).first().waitFor();
  assert.equal(await a.getByText(B.email).count(), 0, 'no email');
  await shot(a, '01-profile-light');
});
await step('02 viewing a profile creates no conversation', async () => {
  assert.equal(await count(A, 'conversations'), 0);
});
await step('03 A follows B', async () => {
  await act(a, 'Follow').click();
  await act(a, 'Following').waitFor();
  assert.equal((await statusOf()).following, true);
});
await step('04 A sends a connection request (rapid double click)', async () => {
  await act(a, 'Connect').dblclick();
  await act(a, 'Cancel request').waitFor();
  assert.equal(await count(B, 'network/connection-requests?direction=incoming'), 1);
  assert.equal(await a.getByTestId('real-profile').getByRole('alert').innerText(), '');
});
await step('05 B accepts on the real profile of A', async () => {
  await b.goto(`/network/profiles/${A.id}`);
  await act(b, 'Accept').click();
  await act(b, 'Remove connection').waitFor();
  await a.reload();
  await act(a, 'Remove connection').waitFor();
});
await step('06 A opens Message from the profile: correct recipient', async () => {
  await act(a, 'Message').dblclick();
  await a.waitForURL(/\/chat\/[0-9a-f-]{36}$/);
  conversation = a.url().split('/').pop();
  await a.getByTestId('peer-profile-button').filter({ hasText: 'Bruno' }).waitFor();
  assert.equal(await count(A, 'conversations'), 1);
});
const composer = (page) => page.locator('[data-composer-field]');
await step('07 a sent message reaches B', async () => {
  await composer(a).fill('hello from the profile');
  await composer(a).press('Enter');
  await a.getByText('hello from the profile').first().waitFor();
  await sleep(500);
  assert.equal(
    (await ok(B.ctx, 'GET', `conversations/${conversation}/messages?limit=10`)).items.length,
    1,
  );
});
await step(
  '08 Back returns to the profile; Message reuses the conversation; refresh and Forward keep it',
  async () => {
    await a.goBack();
    await a.getByRole('heading', { level: 1, name: 'Bruno' }).waitFor();
    await act(a, 'Message').click();
    await a.waitForURL(new RegExp(conversation));
    assert.equal(await count(A, 'conversations'), 1);
    await a.reload();
    await a.getByText('hello from the profile').first().waitFor();
    await a.goBack();
    await a.getByRole('heading', { level: 1, name: 'Bruno' }).waitFor();
    await a.goForward();
    await a.getByTestId('peer-profile-button').waitFor();
  },
);
await step(
  '09 B opens the profile of A from the chat header and returns with the draft intact',
  async () => {
    await b.goto(`/chat/${conversation}`);
    await composer(b).fill('unfinished reply');
    await sleep(1500);
    await b.getByTestId('peer-profile-button').click();
    await b.getByRole('button', { name: 'View Profile' }).click();
    await b.getByTestId('network-profile-link').click();
    await b.waitForURL(new RegExp(`/network/profiles/${A.id}$`));
    await b.getByRole('heading', { level: 1, name: 'Alice' }).waitFor();
    await b.goBack();
    await b.waitForURL(new RegExp(conversation));
    await composer(b).waitFor();
    await sleep(1000);
    assert.equal(await composer(b).inputValue(), 'unfinished reply');
  },
);
const openFeed = async (page) => {
  await page.goto('/network');
  await page
    .getByRole('button', { name: 'Open server Feed' })
    .or(page.getByRole('button', { name: 'Open Network preview' }))
    .first()
    .waitFor();
  if (await page.getByRole('button', { name: 'Open server Feed' }).isVisible())
    await page.getByRole('button', { name: 'Open server Feed' }).click();
};
await step('10 Feed shows real author names, titles and profile links', async () => {
  await openFeed(a);
  const byline = a.getByTestId('author-byline').filter({ hasText: 'Bruno' }).first();
  await byline.waitFor();
  await byline.getByText(title).waitFor();
  await shot(a, '10-feed-authors');
  await byline.click();
  await a.waitForURL(new RegExp(B.id));
  await a.goBack();
  await a.waitForURL(/\/network$/);
});
const openMenu = async (page) => {
  await page.getByTestId('peer-profile-button').click();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('group', { name: /^Options for / }).waitFor();
};
await step('11 A restricts messages: composer closes, the Network stays visible', async () => {
  await a.goto(`/chat/${conversation}`);
  await openMenu(a);
  await a.getByRole('button', { name: 'Restrict messages' }).click();
  await a.getByRole('button', { name: 'Restrict', exact: true }).click();
  await a.getByText('You restricted messages with Bruno').waitFor();
  await shot(a, '11-restricted');
  assert.equal(await composer(a).count(), 0);
  const refused = await api(B.ctx, 'POST', `conversations/${conversation}/messages`, {
    clientMessageId: crypto.randomUUID(),
    text: 'no',
  });
  assert.equal(refused.status, 403);
  await a.goto(`/network/profiles/${B.id}`);
  await act(a, 'Following').waitFor();
  await act(a, 'Remove connection').waitFor();
  assert.equal(await act(a, 'Message').count(), 0, 'Message hidden while restricted');
  await openFeed(a);
  await a.getByText('Bruno public note').first().waitFor();
});
await step('12 B cannot see a remove control for A’s restriction', async () => {
  await b.goto(`/chat/${conversation}`);
  await b.getByTestId('peer-profile-button').waitFor();
  await sleep(800);
  assert.equal(await composer(b).count(), 0);
  await openMenu(b);
  assert.equal(await b.getByRole('button', { name: 'Remove restriction' }).count(), 0);
  await b.keyboard.press('Escape');
});
await step('13 A blocks B from the profile: follows and connection disappear', async () => {
  await a.goto(`/network/profiles/${B.id}`);
  await act(a, 'Block').click();
  await shot(a, '13-block-confirm');
  await a.getByRole('dialog').getByRole('button', { name: 'Block', exact: true }).click();
  await act(a, 'Unblock').waitFor();
  await shot(a, '13-blocked');
  for (const who of [A, B]) assert.equal(await count(who, 'network/connections'), 0);
});
await step('14 B gets "not available" for A’s profile and cannot send', async () => {
  await b.goto(`/network/profiles/${A.id}`);
  await b.getByRole('heading', { name: 'This profile isn’t available' }).waitFor();
  const refused = await api(B.ctx, 'POST', `conversations/${conversation}/messages`, {
    clientMessageId: crypto.randomUUID(),
    text: 'no',
  });
  assert.ok(refused.status >= 400, 'send ' + refused.status);
});
await step('15 Seen is not newly disclosed while blocked', async () => {
  const before = (await ok(B.ctx, 'GET', `conversations/${conversation}`)).conversation;
  await api(A.ctx, 'POST', `conversations/${conversation}/read`, { sequence: 1 });
  const after = (await ok(B.ctx, 'GET', `conversations/${conversation}`)).conversation;
  assert.deepEqual(
    after.peerReadSequence ?? after.peerRead,
    before.peerReadSequence ?? before.peerRead,
  );
});
await step('16 B’s post is gone from A’s Feed', async () => {
  await openFeed(a);
  await a.getByText('Alice public note').first().waitFor();
  assert.equal(await a.getByText('Bruno public note').count(), 0);
});
await step('17 mutual block: A still reaches the unblock control', async () => {
  await ok(B.ctx, 'POST', 'messenger/blocks', { accountId: A.id }).catch(() => {});
  await a.goto(`/network/profiles/${B.id}`);
  await act(a, 'Unblock').waitFor();
  await api(B.ctx, 'DELETE', `messenger/blocks/${A.id}`);
});
await step('18 A unblocks: nothing restored, restriction survives', async () => {
  await act(a, 'Unblock').click();
  await act(a, 'Connect').waitFor();
  await act(a, 'Follow').waitFor();
  assert.equal(await act(a, 'Message').count(), 0, 'still restricted');
  await a.goto(`/chat/${conversation}`);
  await a.getByText('You restricted messages with Bruno').waitFor();
  await openMenu(a);
  await a.getByRole('button', { name: 'Remove restriction' }).click();
  await composer(a).waitFor();
});
await step(
  '18b the other person’s composer closes and reopens live with the restriction',
  async () => {
    await b.goto(`/chat/${conversation}`);
    await composer(b).waitFor();
    await ok(A.ctx, 'POST', 'messenger/restrictions', { accountId: B.id });
    await composer(b).waitFor({ state: 'detached' });
    await api(A.ctx, 'DELETE', `messenger/restrictions/${B.id}`);
    await composer(b).waitFor();
  },
);
await step('19 identity switch: B’s browser signing out leaves no profile behind', async () => {
  await b.goto(`/network/profiles/${A.id}`);
  await b.getByRole('heading', { level: 1, name: 'Alice' }).waitFor();
  await ok(B.ctx, 'DELETE', 'auth/sessions/current');
  await B.ctx.clearCookies();
  await b.evaluate(() => window.dispatchEvent(new Event('online')));
  await b.waitForURL(/\/login/);
});
await step('20 deep link without a session goes to sign-in', async () => {
  await b.goto(`/network/profiles/${A.id}`);
  await b.waitForURL(/\/login/);
});
await step('21 load failure offers a retry that works', async () => {
  await a.route('**/api/v1/network/people/*', (route) => route.abort(), { times: 1 });
  await a.goto(`/network/profiles/${B.id}`);
  await a.getByRole('button', { name: 'Try again' }).click();
  await a.getByRole('heading', { level: 1, name: 'Bruno' }).waitFor();
});
await step('22 keyboard: Follow and the block dialog work without a pointer', async () => {
  await act(a, 'Follow').focus();
  await a.keyboard.press('Enter');
  await act(a, 'Following').waitFor();
  await act(a, 'Block').focus();
  await a.keyboard.press('Enter');
  await a.getByRole('dialog').waitFor();
  await a.keyboard.press('Escape');
  await a.getByRole('dialog').waitFor({ state: 'hidden' });
});
for (const theme of ['light', 'dark', 'midnight']) {
  for (const [device, size] of [
    ['desktop', { width: 1280, height: 860 }],
    ['mobile', { width: 390, height: 844 }],
  ]) {
    await step(`23 ${theme} ${device}: profile fits and actions are reachable`, async () => {
      await a.setViewportSize(size);
      await a.goto(`/network/profiles/${B.id}`);
      await a.evaluate((t) => localStorage.setItem('welcome-theme', t), theme);
      await a.reload();
      await act(a, 'Block').waitFor();
      const overflow = await a.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      assert.ok(overflow <= 0, 'horizontal overflow ' + overflow);
      await shot(a, `23-${theme}-${device}`);
    });
  }
}
await step('24 mobile: Message opens the conversation and Back returns', async () => {
  await a.setViewportSize({ width: 390, height: 844 });
  await a.goto(`/network/profiles/${B.id}`);
  await act(a, 'Message').click();
  await a.waitForURL(new RegExp(conversation));
  await composer(a).waitFor();
  await shot(a, '24-mobile-chat');
  await a.goBack();
  await a.getByRole('heading', { level: 1, name: 'Bruno' }).waitFor();
});
await step('25 a suspended or unknown account is just unavailable', async () => {
  await a.goto(`/network/profiles/${crypto.randomUUID()}`);
  await a.getByRole('heading', { name: 'This profile isn’t available' }).waitFor();
});
await browser.close();
finish(problems);
