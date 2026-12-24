import { fixtureConversations, findConversation, listedSamples } from './fixtures';
import {
  composerMode,
  formatViews,
  headerActions,
  initials,
  matchesFilter,
  matchesQuery,
  subtitle,
  type ChannelConversation,
  type Conversation,
  type GroupConversation,
  type PrivateConversation,
} from './model';

const get = <K extends Conversation['kind']>(id: string, kind: K) => {
  const conversation = findConversation(id);
  if (conversation?.kind !== kind) throw new Error(`${id} is not a ${kind}`);
  return conversation as Extract<Conversation, { kind: K }>;
};

const group = (patch: Partial<GroupConversation>): GroupConversation => ({
  ...get('meduzellar-team', 'group'),
  ...patch,
});
const channel = (patch: Partial<ChannelConversation>): ChannelConversation => ({
  ...get('meduzellar-news', 'channel'),
  ...patch,
});

/** Private chats come only from the Messenger API now (live/); this is its list shape. */
const privateChat: PrivateConversation = {
  kind: 'private',
  id: '0b9f1c2e-6a52-4b8e-9d1a-3c5f7e9a1b2c',
  name: 'Arman Grigoryan',
  time: '18:42',
  preview: 'Hi',
  unread: 0,
  dayLabel: '',
  peer: { id: 'peer', name: 'Arman Grigoryan', online: true },
  messages: [],
  live: true,
};

describe('conversation controls', () => {
  it('private chat: calls and more, never participant management', () => {
    const actions = headerActions(privateChat);
    expect(actions).toEqual(['video-call', 'voice-call', 'more']);
    expect(composerMode(privateChat)).toMatchObject({
      kind: 'message',
      translate: true,
    });
  });

  it.each([
    ['owner', false, ['video-call', 'voice-call', 'add-participant', 'group-settings', 'more']],
    ['admin', false, ['video-call', 'voice-call', 'add-participant', 'group-settings', 'more']],
    ['member', false, ['video-call', 'voice-call', 'more']],
    ['member', true, ['video-call', 'voice-call', 'add-participant', 'more']],
  ] as const)('group %s (members can invite: %s)', (role, membersCanInvite, expected) => {
    expect(headerActions(group({ role, membersCanInvite }))).toEqual(expected);
  });

  it.each([
    ['owner', false, 'publish'],
    ['admin', true, 'publish'],
    ['subscriber', false, 'subscription'],
    ['subscriber', true, 'comment'],
  ] as const)('channel %s (discussion: %s) gets %s', (role, discussion, kind) => {
    expect(composerMode(channel({ role, discussion })).kind).toBe(kind);
    expect(headerActions(channel({ role, discussion }))).toEqual([
      'notifications',
      'search',
      'more',
    ]);
  });

  it('AI assistant: AI controls only, no calls or participants', () => {
    const ai = get('meduzellar-ai', 'ai');
    const actions = headerActions(ai);
    expect(actions).toEqual(['new-ai-conversation', 'ai-history', 'ai-settings', 'more']);
    expect(actions.some((action) => /call|participant/.test(action))).toBe(false);
    expect(composerMode(ai)).toEqual({ kind: 'ai', placeholder: 'Ask Meduzellar AI anything…' });
  });
});

describe('list and header helpers', () => {
  it('has no private fixtures: private chats are real (MA-DEC-022)', () => {
    expect(fixtureConversations.some((c) => c.kind === 'private')).toBe(false);
    expect(matchesFilter(privateChat, 'private')).toBe(true);
  });

  it('filters by kind; All includes the assistant', () => {
    const count = (filter: Parameters<typeof matchesFilter>[1]) =>
      fixtureConversations.filter((c) => matchesFilter(c, filter)).length;
    expect(count('all')).toBe(fixtureConversations.length);
    expect(count('private')).toBe(0);
    expect(count('groups')).toBe(3);
    expect(count('channels')).toBe(3);
  });

  it('searches names and previews, ignoring case', () => {
    const team = get('meduzellar-team', 'group');
    expect(matchesQuery(team, 'DESIGN')).toBe(true);
    expect(matchesQuery(team, '  ')).toBe(true);
    expect(matchesQuery(team, 'zzz')).toBe(false);
  });

  it('describes each kind in the header', () => {
    expect(subtitle(privateChat)).toEqual({ text: 'Online', online: true });
    expect(subtitle(get('meduzellar-team', 'group')).text).toBe('12 members · sample');
    expect(subtitle(get('meduzellar-news', 'channel')).text).toBe('1,248 subscribers');
  });

  it('formats counts and initials', () => {
    expect(formatViews(2430)).toBe('2.4K');
    expect(formatViews(812)).toBe('812');
    expect(initials('Arman Grigoryan')).toBe('AG');
    expect(initials('Support')).toBe('S');
  });

  it('has unique conversation ids that are safe in a URL path', () => {
    const ids = fixtureConversations.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
  });
});

describe('sample people', () => {
  it('a direct chat opens for a sample person, outside the lists, and claims no presence', () => {
    const chat = findConversation('david-chen');
    expect(chat).toMatchObject({ kind: 'private', sample: true, messages: [] });
    expect(subtitle(chat!)).toEqual({ text: 'Sample contact' });
    for (const list of [fixtureConversations, listedSamples])
      expect(list.some((c) => c.id === 'david-chen')).toBe(false);
    expect(findConversation('mira')).toBeUndefined();
  });
});
