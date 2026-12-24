import type { BrowserContext } from '@playwright/test';
import { expect, mockApi, test } from './fixtures';

/**
 * /settings: the session guard and the screens backed by existing APIs (Identity account and
 * sessions, Messenger privacy settings). Answers are mocked here; the real endpoints are
 * covered by apps/api's integration tests.
 *
 * Updated 2026-12-24 with the approved Settings screens: the same requests and checks, at the
 * screens and labels of the new design (sessions are a list, the password form is on
 * Security, support requests are "tickets" on Help & support).
 */
async function signIn(context: BrowserContext) {
  await context.addCookies([
    { name: 'mdz_e2e', value: 'active', domain: '127.0.0.1', path: '/', httpOnly: true },
  ]);
}

const account = {
  accountId: '0193a000-0000-7000-8000-000000000001',
  state: 'ACTIVE',
  requirements: [],
  emailVerified: true,
  phoneVerified: false,
  providers: ['github'],
  hasPassword: true,
};

const other = '0193a000-0000-7000-8000-0000000000bb';

test('a signed-out visitor is sent to sign in', async ({ page }) => {
  await page.goto('/settings');
  await expect(page).toHaveURL(/\/login/);
});

test.describe('signed in', () => {
  test.beforeEach(async ({ context, page }) => {
    await signIn(context);
    // Pages read the account state; the Account test answers it with its own details.
    await page.route('**/api/v1/auth/account', (route) => route.fulfill({ json: account }));
    // Domains a test does not answer behave as switched off on this server (404); a test's
    // own routes, registered later, take precedence.
    const off = { status: 404, json: { error: { code: 'NOT_FOUND' } } };
    for (const domain of ['messenger', 'organizations', 'support'])
      await page.route(`**/api/v1/${domain}/**`, (route) => route.fulfill(off));
    await page.route('**/api/v1/auth/account/preferences', (route) => route.fulfill(off));
  });

  test('Account shows the real account states', async ({ page }) => {
    await mockApi(page, {
      'GET account': { json: account },
      'GET account/profile': {
        json: {
          givenName: 'Ani',
          familyName: 'Hakobyan',
          displayName: 'Ani Hakobyan',
          accountType: 'PERSONAL',
        },
      },
    });
    await page.goto('/settings#personal/account');
    const card = page.locator('section', { hasText: 'Account overview' });
    await expect(card).toContainText('Ani Hakobyan');
    await expect(card).toContainText('Individual');
    await expect(card).toContainText('Active');
    await expect(card).toContainText('Password, GitHub');
    await expect(card.getByText('Not verified')).toBeVisible();
  });

  test('Sessions lists sessions and signs another one out', async ({ page }) => {
    let revoked = false;
    const revokedIds: string[] = [];
    await mockApi(page, {
      'GET sessions': () => ({
        json: {
          items: [
            {
              sessionId: 'current-id',
              createdAt: '2026-12-15T10:00:00Z',
              lastUsedAt: '2026-12-16T09:00:00Z',
              device: 'Chrome on macOS',
              current: true,
            },
            ...(revoked
              ? []
              : [
                  {
                    sessionId: other,
                    createdAt: '2026-12-10T10:00:00Z',
                    lastUsedAt: null,
                    device: 'Firefox on Linux',
                    current: false,
                  },
                ]),
          ],
          nextCursor: null,
        },
      }),
      [`DELETE sessions/${other}`]: () => {
        revoked = true;
        revokedIds.push(other);
        return { status: 204 };
      },
    });
    await page.goto('/settings#personal/devices');
    const list = page.getByRole('list', { name: 'Active sessions' });
    await expect(list).toContainText('Chrome on macOS');
    await expect(list).toContainText('This device');
    await expect(list).toContainText('Current');
    await expect(list).toContainText('Firefox on Linux');
    await list.getByRole('button', { name: 'Sign out' }).click();
    await expect(list).not.toContainText('Firefox on Linux');
    expect(revokedIds).toEqual([other]);
    await expect(page.getByRole('button', { name: 'Sign out all other devices' })).toBeDisabled();
  });

  test('Privacy saves Messenger privacy to the account', async ({ page }) => {
    const profile = {
      accountId: account.accountId,
      username: 'you',
      displayName: 'You',
      discoverable: true,
      showLastSeen: true,
      showOnline: true,
      showTyping: true,
      readReceipts: true,
    };
    const sent: unknown[] = [];
    await page.route('**/api/v1/messenger/profile', (route) =>
      route.fulfill({ json: { profile } }),
    );
    await page.route('**/api/v1/messenger/settings', (route) => {
      const body = route.request().postDataJSON() as Record<string, boolean>;
      sent.push(body);
      Object.assign(profile, body);
      return route.fulfill({ json: { profile } });
    });
    await page.goto('/settings#personal/privacy');
    const receipts = page.getByRole('switch', { name: 'Read receipts' });
    await expect(receipts).toBeChecked();
    await receipts.click();
    await expect(receipts).not.toBeChecked();
    expect(sent).toEqual([{ readReceipts: false }]);
  });

  test('a refused save is reported, not shown as saved', async ({ page }) => {
    await page.route('**/api/v1/messenger/profile', (route) =>
      route.fulfill({
        json: {
          profile: {
            accountId: account.accountId,
            username: 'you',
            displayName: 'You',
            discoverable: true,
            showLastSeen: true,
            showOnline: true,
            showTyping: true,
            readReceipts: true,
          },
        },
      }),
    );
    await page.route('**/api/v1/messenger/settings', (route) =>
      route.fulfill({ status: 429, json: { error: { code: 'RATE_LIMITED', retryAfter: 30 } } }),
    );
    await page.goto('/settings#personal/privacy');
    const online = page.getByRole('switch', { name: 'Show when you are online' });
    await online.click();
    await expect(page.getByRole('alert').filter({ hasText: 'Not saved' })).toBeVisible();
    await expect(online).toBeChecked();
  });

  test('a real account sees none of the sample person’s details', async ({ page }) => {
    await mockApi(page, {
      'GET account/profile': {
        json: {
          givenName: 'Ani',
          familyName: 'Hakobyan',
          displayName: 'Ani Hakobyan',
          accountType: 'PERSONAL',
        },
      },
      'GET sessions': { json: { items: [], nextCursor: null } },
    });
    const screens = ['info', 'account', 'privacy', 'security', 'sessions', 'organization', 'plan'];
    for (const screen of screens) {
      await page.goto(`/settings#personal/${screen}`);
      await expect(page.getByRole('heading', { level: 1 }).locator('visible=true')).toBeVisible();
      await expect(page.locator('body')).not.toContainText(/mira@example\.test|Kestrel|Nora Bell/);
    }
    // The private professional profile is never shown as public.
    await page.goto('/settings#personal/privacy');
    const open = page.getByRole('switch', { name: 'Public professional profile' });
    await expect(open).not.toBeChecked();
    await expect(open).toBeDisabled();
  });

  // ─── MA-DEC-039 personal settings and MA-DEC-040 Office (added 2026-12-16) ─────────

  const preferences = {
    language: 'en',
    region: null,
    timeZone: null,
    dateFormat: 'AUTO',
    timeFormat: 'AUTO',
    signInAlerts: false,
    version: 0,
  };

  test('password change: a wrong current password is explained, a right one confirms', async ({
    page,
  }) => {
    const sent: unknown[] = [];
    await mockApi(page, {
      'GET account/preferences': { json: preferences },
      'POST account/password': (request) => {
        const body = request.postDataJSON() as { currentPassword: string; newPassword: string };
        sent.push(body);
        return body.currentPassword === 'right one here'
          ? { status: 201, json: { revokedSessions: 2 } }
          : {
              status: 400,
              json: {
                error: {
                  code: 'VALIDATION_FAILED',
                  fields: [{ field: 'currentPassword', code: 'INVALID_CREDENTIALS' }],
                },
              },
            };
      },
    });
    await page.goto('/settings#personal/security');
    const form = page.getByRole('form', { name: 'Change password' });
    await form.getByLabel('Current password').fill('wrong one here');
    await form.getByLabel('New password', { exact: true }).fill('a brand new password');
    await form.getByLabel('Repeat new password').fill('a brand new password');
    await form.getByRole('button', { name: 'Change password' }).click();
    await expect(form.getByRole('alert')).toHaveText('The current password is not correct.');
    await form.getByLabel('Current password').fill('right one here');
    await form.getByRole('button', { name: 'Change password' }).click();
    await expect(form.getByRole('status')).toHaveText(
      'Password changed. 2 other sessions were signed out.',
    );
    await expect(form.getByLabel('Current password')).toHaveValue('');
    expect(sent).toHaveLength(2);
  });

  test('mismatched new passwords are not sent', async ({ page }) => {
    let calls = 0;
    await mockApi(page, {
      'GET account/preferences': { json: preferences },
      'POST account/password': () => {
        calls++;
        return { status: 201, json: { revokedSessions: 0 } };
      },
    });
    await page.goto('/settings#personal/security');
    const form = page.getByRole('form', { name: 'Change password' });
    await form.getByLabel('Current password').fill('whatever it is');
    await form.getByLabel('New password', { exact: true }).fill('a brand new password');
    await form.getByLabel('Repeat new password').fill('another new password');
    await form.getByRole('button', { name: 'Change password' }).click();
    await expect(form.getByRole('alert')).toHaveText('The new passwords do not match.');
    expect(calls).toBe(0);
  });

  test('Region & formatting saves with the version it read and recovers from a stale one', async ({
    page,
  }) => {
    const current = { ...preferences };
    const writes: Array<{ ifMatch: string | null; body: unknown }> = [];
    let stale = true;
    await mockApi(page, {
      'GET account/preferences': () => ({ json: current }),
      'PATCH account/preferences': (request) => {
        writes.push({
          ifMatch: request.headers()['if-match'] ?? null,
          body: request.postDataJSON(),
        });
        if (stale) {
          stale = false;
          current.version = 1;
          return { status: 409, json: { error: { code: 'STATE_CONFLICT' } } };
        }
        Object.assign(current, request.postDataJSON(), { version: current.version + 1 });
        return { json: current };
      },
    });
    await page.goto('/settings#personal/language');
    const card = page.locator('section', { hasText: 'Region & formatting' });
    await card.getByLabel('Clock').selectOption('H24');
    await expect(card.getByRole('alert')).toContainText('Changed on another device');
    await expect(card.getByLabel('Clock')).toHaveValue('AUTO');
    await card.getByLabel('Clock').selectOption('H24');
    await expect(card.getByLabel('Clock')).toHaveValue('H24');
    expect(writes).toEqual([
      { ifMatch: '0', body: { timeFormat: 'H24' } },
      { ifMatch: '1', body: { timeFormat: 'H24' } },
    ]);
  });

  test('Who can reach me and blocked people are saved to Messenger', async ({ page }) => {
    const profile = {
      accountId: account.accountId,
      username: 'you',
      displayName: 'You',
      discoverable: true,
      showLastSeen: true,
      showOnline: true,
      showTyping: true,
      readReceipts: true,
      allowNewChats: 'EVERYONE',
      allowCalls: 'EVERYONE',
    };
    const sent: unknown[] = [];
    const unblocked: string[] = [];
    await mockApi(page, { 'GET account/preferences': { json: preferences } });
    await page.route('**/api/v1/messenger/profile', (route) =>
      route.fulfill({ json: { profile } }),
    );
    await page.route('**/api/v1/messenger/settings', (route) => {
      const body = route.request().postDataJSON() as Record<string, string>;
      sent.push(body);
      Object.assign(profile, body);
      return route.fulfill({ json: { profile } });
    });
    await page.route('**/api/v1/messenger/blocks**', (route) => {
      if (route.request().method() === 'DELETE') {
        unblocked.push(new URL(route.request().url()).pathname.split('/').pop()!);
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({
        json: {
          items: [
            {
              accountId: other,
              username: 'pest',
              displayName: 'Pesky Person',
              blockedAt: '2026-12-01T10:00:00Z',
            },
          ],
        },
      });
    });
    await page.goto('/settings#personal/privacy');
    const reach = page.locator('section', { hasText: 'Who can reach me' });
    await reach.getByLabel('Who can call me').selectOption('CONTACTS');
    await expect(reach.getByLabel('Who can call me')).toHaveValue('CONTACTS');
    await reach.getByLabel('Who can start a chat with me').selectOption('NOBODY');
    await expect(reach.getByLabel('Who can start a chat with me')).toHaveValue('NOBODY');
    expect(sent).toEqual([{ allowCalls: 'CONTACTS' }, { allowNewChats: 'NOBODY' }]);
    const blocked = page.locator('section', { hasText: 'Blocked people' });
    await blocked.getByRole('button', { name: 'Unblock Pesky Person' }).click();
    await expect(blocked).toContainText('You haven’t blocked anyone.');
    expect(unblocked).toEqual([other]);
  });

  test('a support ticket is sent and listed', async ({ page }) => {
    const items: unknown[] = [];
    await page.route('**/api/v1/support/requests', (route) => {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON() as { category: string; subject: string };
        const item = {
          id: '0193a000-0000-7000-8000-0000000000cc',
          category: body.category,
          subject: body.subject,
          state: 'OPEN',
          createdAt: '2026-12-16T10:00:00Z',
        };
        items.unshift(item);
        return route.fulfill({ status: 201, json: item });
      }
      return route.fulfill({ json: { items } });
    });
    await page.goto('/settings#personal/help');
    const card = page.locator('section', { hasText: 'Your tickets' });
    await expect(card).toContainText('You have no support tickets.');
    await page.getByRole('button', { name: 'New ticket' }).locator('visible=true').first().click();
    const dialog = page.getByRole('dialog', { name: 'New ticket' });
    await dialog.getByLabel('Topic').selectOption({ label: 'Something is broken' });
    await dialog.getByLabel('Subject').fill('Upload stops');
    await dialog.getByLabel('What happened').fill('The upload stops at half way every time.');
    await dialog.getByRole('button', { name: 'Send ticket' }).click();
    const tickets = card.getByRole('list', { name: 'Your support tickets' });
    await expect(tickets).toContainText('Upload stops');
    await expect(tickets).toContainText('Something is broken');
  });

  test('Office: a member sees the members but no invitation form; edits are disabled', async ({
    page,
  }) => {
    const workspace = {
      id: '0193a000-0000-7000-8000-0000000000dd',
      name: 'Acme Office',
      description: '',
      language: 'en',
      region: null,
      timeZone: null,
      invitePolicy: 'ADMINS',
      memberDirectory: 'MEMBERS',
      version: 1,
      createdAt: '2026-12-16T10:00:00Z',
      role: 'MEMBER',
      permissions: {
        edit: false,
        policy: false,
        readMembers: true,
        changeRoles: false,
        removeMembers: false,
        invite: false,
        audit: false,
      },
    };
    await page.route('**/api/v1/organizations/workspaces', (route) =>
      route.fulfill({ json: { items: [workspace] } }),
    );
    await page.route(`**/api/v1/organizations/workspaces/${workspace.id}/members`, (route) =>
      route.fulfill({
        json: {
          items: [
            {
              accountId: other,
              name: 'Olivia Owner',
              role: 'OWNER',
              joinedAt: '2026-12-16T10:00:00Z',
              you: false,
            },
            {
              accountId: account.accountId,
              name: 'Mark Member',
              role: 'MEMBER',
              joinedAt: '2026-12-16T11:00:00Z',
              you: true,
            },
          ],
        },
      }),
    );
    await page.goto('/settings#office/members');
    const table = page.getByRole('table', { name: 'Members' });
    await expect(table).toContainText('Olivia Owner');
    await expect(table).toContainText('Owner');
    await expect(table.getByRole('button', { name: 'Leave' })).toBeVisible();
    await expect(table.getByRole('button', { name: 'Remove' })).toHaveCount(0);
    await expect(page.getByText('Your role does not allow inviting people here.')).toBeVisible();
    await expect(page.getByLabel('Who can invite')).toBeDisabled();
    await page.goto('/settings#office/workspace');
    await expect(
      page.getByRole('form', { name: 'Workspace details' }).getByLabel('Workspace name'),
    ).toBeDisabled();
    await expect(page.getByRole('form', { name: 'Create workspace' })).toBeVisible();
  });

  test('Office: an owner creates the workspace when there is none', async ({ page }) => {
    const items: unknown[] = [];
    await page.route('**/api/v1/organizations/workspaces', (route) => {
      if (route.request().method() === 'POST') {
        const created = {
          id: '0193a000-0000-7000-8000-0000000000ee',
          name: (route.request().postDataJSON() as { name: string }).name,
          description: '',
          language: 'en',
          region: null,
          timeZone: null,
          invitePolicy: 'ADMINS',
          memberDirectory: 'MEMBERS',
          version: 1,
          createdAt: '2026-12-16T10:00:00Z',
          role: 'OWNER',
          permissions: {
            edit: true,
            policy: true,
            readMembers: true,
            changeRoles: true,
            removeMembers: true,
            invite: true,
            audit: true,
          },
        };
        items.push(created);
        return route.fulfill({ status: 201, json: created });
      }
      return route.fulfill({ json: { items } });
    });
    await page.goto('/settings#office/workspace');
    const form = page.getByRole('form', { name: 'Create workspace' });
    await form.getByLabel('Workspace name').fill('New Office');
    await form.getByRole('button', { name: 'Create workspace' }).click();
    await expect(
      page.getByRole('form', { name: 'Workspace details' }).getByLabel('Workspace name'),
    ).toHaveValue('New Office');
    await expect(page.getByText('Owner', { exact: true })).toBeVisible();
    await expect(page.getByRole('form', { name: 'Create workspace' })).toHaveCount(0);
  });
});

/** With no account service every screen is a preview: each action is simulated. */
test.describe('preview account', () => {
  test.beforeEach(async ({ context, page }) => {
    await signIn(context);
    const off = { status: 404, json: { error: { code: 'NOT_FOUND' } } };
    await page.route('**/api/v1/auth/account', (route) => route.fulfill(off));
    await page.route('**/api/v1/support/**', (route) => route.fulfill(off));
  });

  test('closing the account needs the exact word and removes nothing', async ({ page }) => {
    await page.goto('/settings#personal/account');
    await page.getByRole('button', { name: 'Delete account…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete account' });
    const confirm = dialog.getByRole('button', { name: 'Delete my account' });
    await dialog.getByLabel('Type DELETE to confirm').fill('delete');
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel('Type DELETE to confirm').fill('DELETE');
    await confirm.click();
    await expect(page.getByText('This preview does not delete anything.')).toBeVisible();
    await expect(dialog).toBeHidden();
  });

  test('other devices are signed out after a confirmation', async ({ page }) => {
    await page.goto('/settings#personal/sessions');
    const list = page.getByRole('list', { name: 'Active sessions' });
    await expect(list.getByRole('listitem')).toHaveCount(3);
    await page.getByRole('button', { name: 'Sign out all other devices' }).click();
    const dialog = page.getByRole('dialog', { name: 'Sign out other devices?' });
    await dialog.getByRole('button', { name: 'Sign out 2 devices' }).click();
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Sign out all other devices' })).toBeDisabled();
  });
});
