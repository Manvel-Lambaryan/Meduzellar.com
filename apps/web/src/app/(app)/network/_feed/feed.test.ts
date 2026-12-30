import { mergePosts, emptyDelivery, retainPage, feedIsIdle } from './delivery-state';
import { autosaveDelay } from './draft-sync';
import { draftParts } from './api';
import { captionText, playbackDecision } from './playback';
import assert from 'node:assert/strict';
import {
  allows,
  visiblePage,
  moderate,
  discussionView,
  createBallot,
  vote,
  changeBallot,
  results,
  linkedState,
  transition,
} from './domain';
import { reaction, day, draftQuota, safeLink, validateMedia, blank, contentError } from './rules';
import { historyFor, select, initialQuery, type Entry, type Signals } from './streams';
import { readNotes, saveLocal, saveComment } from './drafts';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  TranslatedText,
  translationLanguage,
  translationOutcome,
  type TranslationRequest,
} from './translated-text';

jest.mock('./feed.module.css', () => ({ body: 'body' }));

type Access = Parameters<typeof allows>[0];
const viewer: Access = {
  actor: {
    kind: 'person',
    id: 'p',
    active: true,
    employee: null,
    granted: new Set(['read', 'manage', 'react', 'vote', 'comment', 'repost']),
  },
  author: 'a',
  office: false,
  authorActive: true,
  blocked: false,
  connected: false,
  following: false,
  member: false,
  authorRecommends: true,
  audience: 'Public',
  comments: 'Everyone',
  download: false,
  state: 'active',
};
const owner = { ...viewer, author: 'p' };
const guest: Access = { ...viewer, actor: { kind: 'guest' } };
test('filter before ordering and limit anonymous pages', () => {
  const page = visiblePage(
    Array.from({ length: 22 }, (_, i) => i),
    (n) => ({ ...guest, blocked: n < 2 }),
    (xs) => {
      assert.equal(xs[0], 2);
      return xs;
    },
    true,
    0,
  );
  assert.equal(page.items.length, 10);
  assert.equal(page.next, null);
  assert(!allows(guest, 'vote'));
  assert(!allows({ ...guest, audience: 'Connections' }, 'read'));
  assert(!allows({ ...viewer, state: 'archived' }, 'read'));
  assert(!allows({ ...viewer, authorActive: false }, 'comment'));
});
test('revocation, identity, self reactions and public thoughts', () => {
  const office: Access = { ...viewer, office: true, member: true, audience: 'Followers' };
  assert(allows(office, 'read'));
  assert(!allows({ ...office, member: false }, 'read'));
  assert(
    !allows(
      {
        ...viewer,
        actor: {
          kind: 'office',
          id: 'o',
          employee: null,
          granted: new Set(['react', 'read']),
          active: true,
        },
      },
      'react',
    ),
  );
  assert(!allows(owner, 'react'));
  assert(!allows(owner, 'repost'));
  assert(allows(owner, 'repost', true));
  assert(!allows({ ...owner, audience: 'Only Me' }, 'repost', true));
  assert.equal(reaction('Like', 'Love'), 'Love');
  assert.equal(reaction('Like', 'Like'), undefined);
});
test('votes remain anonymous and changes never unlock options', () => {
  const poll = { question: 'Which?', options: ['A', 'B'], days: 1, multiple: true };
  const b = createBallot(poll, 0);
  assert.equal(results(b, guest, 0), null);
  const v = vote(b, viewer, 1, [0, 1], 1);
  assert.deepEqual(results(v, owner, 1), { voters: 1, counts: [1, 1], percent: [100, 100] });
  assert.throws(() => vote(v, viewer, 1, [0], 2));
  assert.throws(() => vote(v, viewer, 2, [0], day));
  assert.throws(() => vote(v, viewer, 2, [0, 0], 2));
  const withdrawn = vote(v, viewer, 2, [], 2);
  assert.throws(() => changeBallot(withdrawn, owner, 3, 3, poll));
  assert.equal(results(changeBallot(withdrawn, owner, 3, 3, null), guest, 4)?.voters, 0);
});
test('hide, block and delete are distinct and pins require replacement', () => {
  const d = {
    version: 1,
    pins: ['a', 'b', 'c'],
    nodes: ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({
      id,
      author: id,
      hidden: false,
      parent: i === 4 ? 'a' : i === 5 ? 'e' : null,
    })),
  };
  const blocked = discussionView(d, 'b', new Set(['a']));
  assert.equal(blocked.count, 5);
  assert(blocked.visible.find((n) => n.id === 'e')?.unavailableParent);
  assert.throws(() => moderate(d, owner, 1, 'd', 'pin'));
  assert.deepEqual(moderate(d, owner, 1, 'd', 'pin', undefined, 'b').pins, ['a', 'd', 'c']);
  const hidden = moderate(d, owner, 1, 'a', 'hide');
  assert.equal(discussionView(hidden, 'e', new Set()).count, 3);
  assert.throws(() => moderate(d, owner, 1, 'a', 'delete', 1));
  assert.deepEqual(moderate(d, owner, 1, 'a', 'delete', 3).detached, ['a', 'e', 'f']);
});
test('deletion window and links', () => {
  const deleted = transition(
    { state: 'active', version: 1, deletedAt: null, pinned: true },
    'delete',
    0,
    1,
    true,
  )!;
  assert.equal(transition(deleted, 'restore', day, 2, true)?.pinned, false);
  assert.throws(() => transition(deleted, 'restore', day * 30, 2, true));
  assert.equal(linkedState('denied', 'save', false), 'hidden');
  assert.equal(linkedState('visible', 'save', true), 'removed');
  assert.equal(linkedState('purged', 'thoughts', false), 'unavailable');
});
test('unsafe URLs, oversized media and invalid text', () => {
  assert.equal(safeLink('javascript:alert(1)'), null);
  assert(validateMedia('video', 100, 3840, 2160, 601));
  assert.equal(validateMedia('image', 20000000, 4096, 2000), null);
  assert(contentError({ ...blank(), text: 'a'.repeat(5001) }, 0));
  assert(draftQuota('employee', 20, 0).full);
  assert(draftQuota('office', 160, 0).warn);
});
test('draft isolation, conflicts and expiration', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const items = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => items.get(k),
      setItem: (k: string, v: string) => items.set(k, v),
    },
  });
  try {
    const draft = { id: 'a', version: 0, at: 0, body: { ...blank(), text: 'draft' } };
    assert.equal(saveLocal('one', draft).kind, 'stored');
    assert.equal(saveLocal('one', draft).kind, 'conflict');
    assert(saveComment('one', 'a', 'hello', ''));
    assert.equal(readNotes('two', Date.now()).posts.length, 0);
    assert.equal(readNotes('one', Date.now() + day).comments.length, 0);
    assert.equal(readNotes('one', Date.now() + 60 * day).posts.length, 0);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  }
});
test('stream isolation, duplicate ids, filters and history', () => {
  const signals: Signals = {
    me: 'me',
    following: ['a'],
    connected: ['b'],
    skills: [],
    interests: [],
    hidden: [],
    weights: { JS: 1 },
    actions: [],
  };
  const e: Entry = {
    id: 'a',
    author: 'a',
    office: false,
    name: 'Anna',
    username: 'anna',
    title: 'Title',
    text: 'Hello',
    topic: ['JS'],
    skills: [],
    technology: [],
    created: 1,
    likes: 0,
    comments: 0,
    types: ['Update'],
    format: 'Text only',
    language: 'English',
  };
  const rows = [e, e, { ...e, id: 'b', author: 'b', created: 2, topic: ['TS'] }];
  assert.equal(select(rows, 'Latest', initialQuery(), signals, 3)[0]?.item.id, 'b');
  assert.equal(select(rows, 'Following', initialQuery(), signals, 3).length, 1);
  assert.equal(select(rows, 'Projects', initialQuery(), signals, 3).length, 0);
  assert.equal(select(rows, 'Following', { ...initialQuery(), q: '#TS' }, signals, 3).length, 0);
  assert.equal(historyFor([{ text: 'old', at: 0 }], 31 * day, 'new').length, 1);
});

import { groupsFor, translationSession, translateChoice } from './integration';
import { mayReleaseSource, editPlan } from './publication';

test('only exclusive temporary sources with committed recoverable outputs can be released', () => {
  const item: Parameters<typeof mayReleaseSource>[0] = {
    id: 'i',
    kind: 'image',
    width: 1100,
    height: 1100,
    bytes: 200,
    duration: 0,
    alt: '',
    status: 'ready',
    verifiedSizes: [320, 640],
    durable: true,
    recoverable: true,
    temporary: true,
    exclusive: true,
  };
  assert(mayReleaseSource(item, true));
  assert(!mayReleaseSource({ ...item, status: 'uploading' }, true));
  assert(!mayReleaseSource({ ...item, status: 'failed' }, true));
  assert(!mayReleaseSource({ ...item, verifiedSizes: [320] }, true));
  assert(!mayReleaseSource({ ...item, exclusive: false }, true));
  assert(!mayReleaseSource(item, false));
});
test('edit version, immutable primary and category-only history', () => {
  const body = { ...blank(), text: 'before', audience: 'Public' as const };
  const post = { version: 1, body, media: [], created: 0, pollLocked: false };
  const actor: Access = {
    ...owner,
    actor: {
      kind: 'person',
      id: 'p',
      employee: null,
      active: true,
      granted: new Set(['read', 'manage', 'publish']),
    },
  };
  const edit = (patch: Partial<typeof body>, version = 1) =>
    editPlan(post, version, { ...body, ...patch }, [], actor, new Set(), new Set(), 1);
  assert.throws(() => edit({ primary: 'media' }));
  assert.throws(() => edit({ text: 'new' }, 2));
  assert.deepEqual(edit({ text: 'new' }).history, { time: 1, categories: ['Text'] });
});
test('translation deduplication, revocation and account isolation', async () => {
  const cache = translationSession();
  const target = {
    viewer: 'a',
    identity: 'a',
    accessVersion: '1',
    kind: 'post' as const,
    id: 'x',
    version: 1,
    language: 'hy',
  };
  let calls = 0,
    allowed = true;
  const request = async () => String(++calls);
  const read = () => cache.resolve(target, () => allowed, request);
  assert.deepEqual(await Promise.all([read(), read()]), ['1', '1']);
  assert.equal(await cache.resolve({ ...target, viewer: 'b' }, () => true, request), '2');
  allowed = false;
  await assert.rejects(read());
  allowed = true;
  const stale = read();
  cache.cancel();
  await assert.rejects(stale);
  assert(
    translateChoice({
      manual: true,
      never: true,
      page: false,
      auto: false,
      understood: true,
      eligible: true,
    }),
  );
});
test('fixed windows, unread grouping, mention precedence and self exclusion', () => {
  const comments = Array.from({ length: 5 }, (_, i) => ({
    actor: String(i),
    action: String(i),
    object: 'p',
    kind: 'comment' as const,
    at: i,
    read: false,
  }));
  assert.equal(groupsFor('me', comments, day).badge, '1');
  assert.equal(groupsFor('0', comments, day).badge, '4');
  assert.equal(
    groupsFor('me', [...comments, { ...comments[0]!, kind: 'mention' }], day).badge,
    '5',
  );
  assert.equal(
    groupsFor('me', [...comments, { ...comments[0]!, action: 'next', at: 600000 }], day).badge,
    '2',
  );
  const reactions = comments.map((c) => ({ ...c, kind: 'reaction' as const }));
  assert.equal(
    groupsFor('me', [...reactions, { ...reactions[0]!, action: 'next', at: day }], day).badge,
    '2',
  );
});

test('autoplay visibility boundaries preserve hysteresis', () => {
  for (const [visible, action] of [
    [0.49, 'pause'],
    [0.5, 'retain'],
    [0.69, 'retain'],
    [0.7, 'play'],
    [0.71, 'play'],
  ] as const)
    expect(playbackDecision(visible, true, true)).toBe(action);
  expect(playbackDecision(0.69, true, false)).toBe('retain');
  expect(playbackDecision(0.71, false, true)).toBe('pause');
});
test('captions normalize timestamps and reject invalid or executable content', () => {
  expect(captionText('srt', '1\r\n00:00:01,000 --> 00:00:02,000\r\nSubtitles')).toBe(
    'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nSubtitles\n',
  );
  expect(captionText('vtt', 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nTitle')).toContain('Title');
  expect(captionText('srt', '1\n00:00:02,000 --> 00:00:01,000\nBad')).toBeNull();
  expect(captionText('vtt', 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n<script>')).toBeNull();
});

test('autosave debounces and bounds a continuous editing burst', () => {
  expect(autosaveDelay(0, 0)).toBe(3000);
  expect(autosaveDelay(0, 11999)).toBe(3000);
  expect(autosaveDelay(0, 14000)).toBe(1000);
  expect(autosaveDelay(0, 15000)).toBe(0);
});
test('large Armenian, emoji and JSON escapes stay below the shared body ceiling', () => {
  for (const text of [
    'ա'.repeat(5000),
    '😀'.repeat(5000),
    '\u0001'.repeat(5000),
    '\\'.repeat(5000),
  ]) {
    const serialized = JSON.stringify({
      text,
      references: Array.from({ length: 10 }, () => 'x'.repeat(128)),
    });
    const parts = draftParts(serialized);
    expect(parts.join('')).toBe(serialized);
    expect(parts.length).toBeLessThanOrEqual(8);
    parts.forEach((body, part) =>
      expect(
        new TextEncoder().encode(
          JSON.stringify({ transfer: '00000000-0000-4000-8000-000000000000', part, body }),
        ).length,
      ).toBeLessThan(16 * 1024),
    );
    expect(JSON.parse(parts.join('')).text).toBe(text);
  }
});

test('server delivery merges repeated pages without changing the reading order or growing past 100', () => {
  const row = (id: number) => ({ id: String(id) });
  const before = [row(2), row(1), row(4)];
  expect(mergePosts(before, [row(1), row(3)])).toEqual([row(2), row(1), row(4), row(3)]);
  expect(
    mergePosts(
      before,
      Array.from({ length: 150 }, (_, i) => row(i)),
    ),
  ).toHaveLength(100);
});

test('evicts resident pages, keeps only their checkpoints, and can load backwards', () => {
  const page = (i: number) => ({
    via: 'page-' + i,
    after: 'page-' + (i + 1),
    items: Array.from({ length: 10 }, (_, j) => ({ id: String(i * 10 + j) })),
  });
  const delivery = Array.from({ length: 105 }, (_, i) => page(i)).reduce(
    (state, next, i) => retainPage(state, next, i ? 'next' : 'first'),
    emptyDelivery<{ id: string }>(),
  );
  expect(delivery.pages.flatMap((p) => p.items)).toHaveLength(100);
  expect(delivery.pages.at(-1)?.items.at(-1)?.id).toBe('1049');
  expect(delivery.earlier.at(-1)).toEqual({ via: 'page-94', after: 'page-95' });
  const reversed = retainPage(delivery, page(94), 'previous');
  expect(reversed.pages[0]?.items[0]?.id).toBe('940');
  expect(reversed.pages.at(-1)?.after).toBe('page-104');
  expect(reversed.pages.flatMap((p) => p.items)).toHaveLength(100);
});

test('polling cannot advance the last meaningful activity clock', () => {
  const clickedAt = 60_000;
  for (let poll = 1; poll < 30; poll++)
    expect(feedIsIdle(clickedAt, clickedAt + poll * 60_000)).toBe(false);
  expect(feedIsIdle(clickedAt, clickedAt + 30 * 60_000)).toBe(true);
  expect(feedIsIdle(clickedAt + 30 * 60_000, clickedAt + 30 * 60_000 + 1)).toBe(false);
});

test('retains recovery after 260 forward pages and 200 evicted checkpoints', () => {
  const slice = (i: number) => ({
    via: 'via-' + i,
    after: 'via-' + (i + 1),
    items: Array.from({ length: 10 }, (_, j) => ({ id: String(i * 10 + j) })),
  });
  let delivery = emptyDelivery<{ id: string }>();
  for (let i = 0; i < 260; i++) delivery = retainPage(delivery, slice(i), i ? 'next' : 'first');
  expect(delivery.pages.flatMap((p) => p.items)).toHaveLength(100);
  expect(delivery.pages.at(-1)?.items.at(-1)?.id).toBe('2599');
  expect(delivery.earlier).toHaveLength(200);
  expect(delivery.truncated).toBe(true);
  for (let i = 249; i >= 50; i--) delivery = retainPage(delivery, slice(i), 'previous');
  expect(delivery.earlier).toHaveLength(0);
  expect(delivery.pages[0]?.items[0]?.id).toBe('500');
  expect(delivery.truncated).toBe(true);
  expect(retainPage(delivery, slice(0), 'first').truncated).toBeUndefined();
});

describe('Feed post translation contract', () => {
  const request: TranslationRequest = {
    resource: {
      module: 'network.feed',
      type: 'post',
      id: 'post-1',
      field: 'text',
      contentVersion: 7,
    },
    targetLanguage: 'hy',
  };
  const data = {
    ...request,
    sourceLanguage: 'en',
    status: 'translated',
    translatedText: 'Բարև <script>alert(1)</script>\n🌍',
  };

  test('accepts only a structurally valid matching translation', () => {
    assert.deepEqual(translationOutcome({ ok: true, data }, request), {
      kind: 'translated',
      text: data.translatedText,
      language: 'hy',
    });
    const same = { ...data, translatedText: undefined };
    for (const corrupt of [
      null,
      same,
      { ...data, translatedText: '  ' },
      { ...data, targetLanguage: 'ru' },
      { ...data, sourceLanguage: 'invalid_locale' },
      ...Object.entries({
        module: 'chat',
        type: 'comment',
        id: 'post-2',
        field: 'title',
        contentVersion: 8,
      }).map(([key, value]) => ({ ...data, resource: { ...request.resource, [key]: value } })),
    ]) {
      assert.deepEqual(translationOutcome({ ok: true, data: corrupt }, request), {
        kind: 'unavailable',
      });
    }
    assert.deepEqual(translationOutcome(null, request), { kind: 'unavailable' });
  });

  test.each([
    ['hy', 'hy', 'hy', 'same_language'],
    ['EN-us', 'en-US', 'en-US', 'same_language'],
    ['en', 'hy', 'hy', 'unavailable'],
    ['ru', 'en', 'en', 'unavailable'],
    ['en-GB', 'en-US', 'en-US', 'unavailable'],
    ['zh-Hant', 'zh-Hans', 'zh-Hans', 'unavailable'],
    ['en_US', 'en-US', 'en-US', 'unavailable'],
    ['en-US', 'en_US', 'en-US', 'unavailable'],
  ])('validates same_language for %s → %s', (sourceLanguage, targetLanguage, target, kind) => {
    assert.deepEqual(
      translationOutcome(
        {
          ok: true,
          data: {
            resource: request.resource,
            status: 'same_language',
            sourceLanguage,
            targetLanguage,
          },
        },
        { ...request, targetLanguage: target },
      ),
      { kind },
    );
  });

  test('distinguishes permission, version and language errors from temporary failures', () => {
    for (const status of [401, 403, 404])
      assert.deepEqual(translationOutcome({ ok: false, status }, request), { kind: 'revoked' });
    for (const status of [400, 409, 413, 422])
      assert.deepEqual(translationOutcome({ ok: false, status }, request), { kind: 'unavailable' });
    for (const status of [0, 500, 502, 503, 504])
      assert.deepEqual(translationOutcome({ ok: false, status }, request, 1000), {
        kind: 'retry',
        until: 1000,
      });
    for (const [retryAfter, until] of [
      [3, 4000],
      [-1, 1000],
      [Infinity, 1000],
      ['3', 1000],
    ]) {
      assert.deepEqual(
        translationOutcome({ ok: false, status: 429, error: { retryAfter } }, request, 1000),
        { kind: 'retry', until },
      );
    }
  });

  test('normalizes explicit BCP 47 preferences without inferring a language', () => {
    for (const [input, expected] of [
      ['hy', 'hy'],
      ['EN-us', 'en-US'],
      ['ar', 'ar'],
      ['ru', 'ru'],
    ])
      assert.equal(translationLanguage(input), expected);
    for (const input of [undefined, null, 1, '', 'en_US', ' en', '🌍'])
      assert.equal(translationLanguage(input), undefined);
  });

  test('renders unchanged, escaped text and no action without a complete activation', () => {
    const original = 'Հայերեն <img src=x onerror=alert(1)>\nРусский 😀';
    const scope = { account: 'a', identity: 'i', sessionRevision: 's', accessRevision: 'r' };
    const client = {
      translate: async () => {
        throw new Error('render must never translate');
      },
    };
    const render = (props: ComponentProps<typeof TranslatedText>) =>
      renderToStaticMarkup(createElement(TranslatedText, props));
    const props = { original, resource: request.resource };
    const activation = { client, targetLanguage: 'hy', scope };
    const baseline = render(props);
    assert.equal(
      baseline,
      '<p class="body">Հայերեն &lt;img src=x onerror=alert(1)&gt;\nРусский 😀</p>',
    );
    assert.equal(render({ ...props, activation: { ...activation, targetLanguage: '' } }), baseline);
    assert.equal(
      render({ ...props, activation: { ...activation, scope: { ...scope, accessRevision: '' } } }),
      baseline,
    );
    assert.equal(
      render({ ...props, resource: { ...request.resource, contentVersion: 0 }, activation }),
      baseline,
    );
    assert.doesNotMatch(render({ ...props, original: ' ', activation }), /<button/);
    assert.match(render({ ...props, activation }), /<button[^>]*>Translate<\/button>/);
  });
});
