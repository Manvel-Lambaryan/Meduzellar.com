import { expect, test as base, type Page, type Request as PwRequest } from '@playwright/test';

/**
 * Public routes, with their expected status, robots directive and main heading.
 * `schemes` lists the color schemes with a distinct rendering: Coming Soon and
 * the 404 are always dark, so one visual baseline covers them.
 */
export const routes = [
  {
    name: 'coming-soon',
    path: '/',
    status: 200,
    robots: 'index, follow',
    heading: /Coming Soon/,
    schemes: ['dark'],
  },
  {
    name: 'welcome',
    path: '/barev',
    status: 200,
    robots: 'noindex, nofollow',
    heading: /Meduzellar/,
    schemes: ['light', 'dark'],
  },
  {
    name: 'workspace',
    path: '/workspace/choose',
    status: 200,
    robots: 'noindex, nofollow',
    heading: /Meduzellar/,
    schemes: ['light', 'dark'],
  },
  {
    name: 'login',
    path: '/login',
    status: 200,
    robots: 'noindex, nofollow',
    heading: /Sign in/,
    schemes: ['light', 'dark'],
  },
  {
    name: 'register',
    path: '/register',
    status: 200,
    robots: 'noindex, nofollow',
    heading: /Create Account/,
    schemes: ['light', 'dark'],
  },
  {
    name: 'not-found',
    path: '/this-page-does-not-exist',
    status: 404,
    robots: 'noindex',
    heading: /Page Not Found/,
    schemes: ['dark'],
  },
] as const;

/**
 * Fails the test on any browser console error, uncaught exception or CSP
 * violation. Expected mocked API errors are handled by the page.
 */
export const test = base.extend<{
  consoleErrors: string[];
  identityApi: void;
}>({
  /**
   * No API server runs in the browser suite. Every `/api/v1` call is
   * answered here. Unmocked requests return 503.
   */
  identityApi: [
    async ({ page }, use) => {
      await page.route('**/api/v1/**', (route) => {
        const url = route.request().url();

        if (url.endsWith('/api/v1/auth/config'))
          return route.fulfill({
            json: {
              consentVersion: 1,
              providers: [],
            },
          });

        // Professional profiles are off unless a test turns them on,
        // as in production.
        if (/\/api\/v1\/network\/(me\/onboarding|taxonomy)$/.test(url))
          return route.fulfill({
            status: 404,
            json: {
              error: {
                code: 'NOT_FOUND',
              },
            },
          });

        // The assistant is off unless a test turns it on (MA-DEC-043), as in production.
        if (url.includes('/api/v1/ai/'))
          return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND' } } });

        // The account menu's own-account header (MA-DEC-028): no name by
        // default, so the menu falls back to the Messenger profile.
        if (url.endsWith('/api/v1/auth/account/profile'))
          return route.fulfill({
            json: {
              givenName: null,
              familyName: null,
              displayName: null,
              accountType: 'PERSONAL',
            },
          });

        // Network notices on the notifications page: nothing to tell by default.
        if (url.endsWith('/api/v1/network/people/notices'))
          return route.fulfill({ json: { items: [], unread: 0 } });

        const messenger = messengerAnswer(route.request());

        return messenger
          ? route.fulfill(messenger)
          : route.fulfill({
              status: 503,
              json: {
                error: {
                  code: 'DEPENDENCY_UNAVAILABLE',
                },
              },
            });
      });

      await use();
    },
    { auto: true },
  ],

  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];

      page.on('console', (message) => {
        // Expected contract answers from the mocked API
        // are handled by the page itself.
        const expectedApiAnswer =
          message.location().url.includes('/api/v1/') &&
          /status of (400|401|403|409|429)/.test(message.text());

        if (
          message.type() === 'error' &&
          !/status of 404/.test(message.text()) &&
          !expectedApiAnswer
        ) {
          errors.push(message.text());
        }
      });

      page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));

      await use(errors);

      expect(errors, 'browser console errors').toEqual([]);
    },
    { auto: true },
  ],
});

/**
 * Account pages behind the Identity API. Kept out of `routes` so the
 * visual suite gains no screenshot without an approved baseline
 * (references for DSG-28 are MISSING_REFERENCE).
 */
export const accountRoutes = [
  {
    name: 'complete-account',
    path: '/account/complete',
    heading: /Check your email/,
  },
  {
    name: 'recovery',
    path: '/account/recovery',
    heading: /Reset your password/,
  },
] as const;

export type MockAnswer = {
  status?: number;
  json?: unknown;
};

/**
 * Messenger answers for the browser suite: one private conversation,
 * so the live private chat UI renders without a server.
 *
 * This checks layout and controls only. Real messaging is verified
 * by the two-user test against the real API, socket and database.
 */
export const liveChat = {
  id: '0193a000-0000-7000-8000-0000000000c1',
  name: 'Arman Grigoryan',
};

const viewer = '0193a000-0000-7000-8000-000000000001';
const peerId = '0193a000-0000-7000-8000-0000000000a1';

/** The fields of MA-DEC-037 and MA-DEC-038 on a message that uses none of them. */
export const messageExtras = {
  attachments: [],
  reply: null,
  forwardHops: 0,
  reactions: [],
  reactionVersion: 0,
};

export const liveMessages = [
  [1, peerId, 'Hi! 👋\nHow is the homepage going?'],
  [2, viewer, 'Hi, Arman!\nIt’s almost ready. The new futuristic version looks amazing. 🚀'],
  [3, peerId, 'The new design looks great! 👌\nLet’s review it together in a call?'],
].map(([sequence, sender, text]) => ({
  id: `0193a000-0000-7000-8000-00000000010${sequence}`,
  conversationId: liveChat.id,
  sequence,
  senderAccountId: sender,
  mine: sender === viewer,
  clientMessageId: null,
  state: 'VISIBLE',
  kind: 'text',
  text,
  voice: null,
  call: null,
  revision: 1,
  createdAt: `2026-12-08T14:${20 + Number(sequence) * 8}:00.000Z`,
  editedAt: null,
  deletedAt: null,
  ...messageExtras,
}));

export const liveConversation = {
  id: liveChat.id,
  kind: 'private',

  peer: {
    accountId: peerId,
    username: 'arman',
    displayName: liveChat.name,
    online: true,
    lastSeenAt: null,
  },

  lastSequence: 3,
  lastMessageAt: liveMessages[2]!.createdAt,
  delivered: 3,
  read: 3,
  peerDelivered: 2,
  peerRead: 2,
  unread: 0,
  lastMessage: liveMessages[2],
  blockedByMe: false,
  canSend: true,
  muted: false,
  mutedUntil: null,
  archived: false,
  pinnedAt: null,
  markedUnread: false,
  clearedSequence: 0,
  draft: null,
  pinsVersion: 0,
};

/**
 * A few discoverable people for the Chats search, in the shape GET messenger/people answers.
 * Matching here is only a stand-in; ranking and privacy are proven against the real database.
 */
export const directory = [
  { accountId: peerId, username: 'arman', displayName: liveChat.name },
  {
    accountId: '0193a000-0000-7000-8000-0000000000a2',
    username: 'tiko',
    displayName: 'Tiko Hakobyan',
  },
  {
    accountId: '0193a000-0000-7000-8000-0000000000a3',
    username: 'tigran_m',
    displayName: 'Տիգրան Մարտիրոսյան',
  },
  {
    accountId: '0193a000-0000-7000-8000-0000000000a4',
    username: 'tigran_p',
    displayName: 'Тигран Петров',
  },
];

function messengerAnswer(request: PwRequest): MockAnswer | null {
  const { pathname } = new URL(request.url());
  const method = request.method();
  const conversation = `/api/v1/conversations/${liveChat.id}`;

  if (method === 'GET' && pathname === '/api/v1/messenger/people') {
    const q = (new URL(request.url()).searchParams.get('q') ?? '').toLocaleLowerCase();
    return {
      json: {
        items: directory.filter((person) =>
          [person.username, person.displayName.toLocaleLowerCase()].some((text) =>
            text.includes(q),
          ),
        ),
        nextCursor: null,
      },
    };
  }

  // A person card (MA-DEC-034): Arman shares professional details; Tiko shares nothing.
  const card = /^\/api\/v1\/messenger\/people\/([0-9a-f-]{36})$/.exec(pathname);
  if (method === 'GET' && card) {
    const person = directory.find((item) => item.accountId === card[1]);
    if (!person) return { status: 404, json: { error: { code: 'NOT_FOUND' } } };
    const contact = person.accountId === peerId;
    return {
      json: {
        person: {
          ...person,
          accountType: 'INDIVIDUAL',
          presence: contact ? { online: true, lastSeenAt: null } : null,
          professional: contact
            ? {
                status: { code: 'professional', label: 'Professional' },
                specializations: [
                  {
                    code: 'backend-developer',
                    label: 'Backend Developer',
                    level: { code: 'senior', label: 'Senior' },
                    primary: true,
                  },
                ],
                skills: [{ code: 'typescript', label: 'TypeScript' }],
              }
            : null,
          conversationId: contact ? liveChat.id : null,
          blockedByMe: false,
        },
      },
    };
  }

  if (method === 'GET' && pathname === '/api/v1/messenger/profile')
    return {
      json: {
        profile: {
          accountId: viewer,
          username: 'you',
          displayName: 'You',
          discoverable: true,
          showLastSeen: true,
          showOnline: true,
          showTyping: true,
          readReceipts: true,
        },
      },
    };

  if (method === 'GET' && pathname === '/api/v1/conversations')
    return {
      json: {
        items: [liveConversation],
        nextCursor: null,
      },
    };

  if (method === 'GET' && pathname === conversation)
    return {
      json: {
        conversation: liveConversation,
      },
    };

  if (method === 'GET' && pathname === `${conversation}/messages`)
    return {
      json: {
        items: new URL(request.url()).searchParams.has('after') ? [] : liveMessages,
        hasMore: false,
        hasNewer: false,
        changeCursor: '0.0',
      },
    };

  if (method === 'GET' && pathname === `${conversation}/changes`)
    return { json: { items: [], hiddenIds: [], cursor: '0.0', hasMore: false } };

  if (method === 'GET' && pathname === `${conversation}/pins`)
    return { json: { items: [], version: 0 } };

  if (method === 'PUT' && pathname === `${conversation}/draft`) return { json: { draft: null } };

  if (method === 'POST' && pathname === '/api/v1/messenger/search')
    return { json: { items: [], nextCursor: null, scanned: 0 } };

  if (method === 'POST' && pathname === `${conversation}/receipts`)
    return {
      json: {
        delivered: 3,
        read: 3,
        unread: 0,
      },
    };

  if (method === 'POST' && pathname === `${conversation}/messages`) {
    const body = request.postDataJSON() as {
      clientMessageId: string;
      text: string;
    };

    return {
      status: 201,
      json: {
        message: {
          ...liveMessages[1],
          id: '0193a000-0000-7000-8000-000000000199',
          sequence: 4,
          clientMessageId: body.clientMessageId,
          text: body.text,
          createdAt: new Date().toISOString(),
        },
      },
    };
  }

  if (pathname.startsWith('/api/v1/conversations/') && method === 'GET')
    return {
      status: 404,
      json: {
        error: {
          code: 'NOT_FOUND',
        },
      },
    };

  return null;
}

/**
 * Answers Identity API calls (`'POST register'`, `'GET account'`, …).
 * A function answer sees the request for body assertions.
 * Later mocks take precedence over earlier ones.
 */
export async function mockApi(
  page: Page,
  answers: Record<string, MockAnswer | ((request: PwRequest) => MockAnswer)>,
) {
  await page.route('**/api/v1/auth/**', async (route) => {
    const request = route.request();

    const key = `${request.method()} ${new URL(request.url()).pathname.replace(
      '/api/v1/auth/',
      '',
    )}`;

    const answer = answers[key];

    if (!answer) return route.fallback();

    const { status = 200, json } = typeof answer === 'function' ? answer(request) : answer;

    return json === undefined ? route.fulfill({ status }) : route.fulfill({ status, json });
  });
}

/**
 * A PENDING account that still needs both verification codes.
 */
export const pendingAccount = {
  accountId: '0193a000-0000-7000-8000-000000000001',
  state: 'PENDING',
  requirements: ['email_verification', 'phone_verification'],
  emailVerified: false,
  phoneVerified: false,
  providers: [],
  hasPassword: true,
};

export async function setColorScheme(page: Page, scheme: 'light' | 'dark' | 'midnight') {
  await page.emulateMedia({
    colorScheme: scheme === 'light' ? 'light' : 'dark',
    reducedMotion: 'reduce',
  });

  // Midnight (MA-DEC-029) is never the OS scheme: it is chosen in the
  // switcher and saved, so every page load starts from the saved choice.
  if (scheme === 'midnight') {
    await page.addInitScript(() => {
      try {
        localStorage.setItem('welcome-theme', 'midnight');
      } catch {
        // about:blank has no storage.
      }
    });

    if (page.url().startsWith('http')) {
      await page.evaluate(() => {
        localStorage.setItem('welcome-theme', 'midnight');
        document.documentElement.dataset.theme = 'midnight';
        window.dispatchEvent(new Event('storage'));
      });
    }
  }
}

/**
 * Gives the browser a session that the server-side check behind /chat
 * accepts (e2e/mock-identity-api.mjs).
 * Browser-side API calls are still mocked per test.
 */
export async function activeServerSession(page: Page) {
  await page.context().addCookies([
    {
      name: 'mdz_e2e',
      value: 'active',
      domain: '127.0.0.1',
      path: '/',
    },
  ]);
}

export { expect };
