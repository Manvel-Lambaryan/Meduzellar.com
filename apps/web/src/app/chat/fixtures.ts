import { me, people } from '../../demo/people';
import type { Conversation, PrivateConversation, SavedConversation } from './model';

/**
 * DEVELOPMENT FIXTURES — sample groups, channels and AI for the Chat UI preview.
 *
 * Every name and message here is invented for the approved design references (2026-12-07).
 * Nothing is loaded from or sent to a server: groups, channels and AI have no backend
 * (see docs/architecture/CHAT_UI_AUTHORIZATION_2026-12-07.md), and the page says so on
 * screen. Private chats are real since MA-DEC-022 (live/), so there are no private fixtures.
 *
 * The viewer's roles are chosen to show every permission rule: admin in one group, plain
 * member in another; subscriber, owner and discussion-enabled subscriber in the channels.
 */
export const fixtureConversations: Conversation[] = [
  {
    kind: 'group',
    id: 'meduzellar-team',
    name: 'Meduzellar Team',
    time: '20:50',
    preview: 'Anna: The new design looks great! Let’s review it together in a call?',
    pinned: true,
    unread: 1,
    dayLabel: 'Today',
    role: 'admin',
    membersCanInvite: false,
    memberCount: 12,
    icon: 'team',
    members: [
      { id: 'arman', name: 'Arman Grigoryan', online: true },
      { id: 'anna', name: 'Anna Petrosyan', online: true },
    ],
    messages: [
      {
        id: 'g1',
        from: 'arman',
        time: '20:31',
        blocks: [{ type: 'paragraph', text: 'Hi! 👋\nHow is the homepage going?' }],
      },
      {
        id: 'g2',
        from: 'me',
        time: '20:39',
        read: true,
        blocks: [
          {
            type: 'paragraph',
            text: 'Hi, team!\nIt’s almost ready. The new futuristic version looks amazing. 🚀',
          },
        ],
      },
      {
        id: 'g3',
        from: 'anna',
        time: '20:50',
        blocks: [
          {
            type: 'paragraph',
            text: 'The new design looks great! 👌\nLet’s review it together in a call?',
          },
        ],
      },
    ],
  },
  {
    kind: 'ai',
    id: 'meduzellar-ai',
    name: 'Meduzellar AI',
    time: '18:31',
    preview: 'How can I help you today?',
    unread: 0,
    dayLabel: 'Today',
    messages: [
      {
        id: 'a1',
        from: 'assistant',
        time: '18:20',
        blocks: [
          { type: 'paragraph', text: '👋 Hello!\nI’m Meduzellar AI.\nHow can I help you today?' },
        ],
      },
      {
        id: 'a2',
        from: 'me',
        time: '18:28',
        read: true,
        blocks: [
          { type: 'paragraph', text: 'Can you help me plan the next sprint for the Marketplace?' },
        ],
      },
      {
        id: 'a3',
        from: 'assistant',
        time: '18:31',
        blocks: [
          {
            type: 'paragraph',
            text: 'Of course! Here’s a concise sprint plan for the Marketplace:',
          },
          {
            type: 'checklist',
            items: [
              'Finalize P0 requirements',
              'Prepare API contracts',
              'Define tasks and estimates',
              'Set priority and timeline',
            ],
          },
          { type: 'paragraph', text: 'Would you like me to create a detailed plan with tasks? 🚀' },
        ],
      },
    ],
  },
  {
    kind: 'channel',
    id: 'meduzellar-news',
    name: 'Meduzellar News',
    time: '19:51',
    preview: 'New update is almost ready!',
    muted: true,
    unread: 0,
    dayLabel: 'Today',
    role: 'subscriber',
    discussion: false,
    subscribers: 1248,
    subscribed: true,
    icon: 'megaphone',
    publications: [
      {
        id: 'n1',
        time: '19:51',
        title: '🚀 New Update is Almost Ready!',
        blocks: [
          {
            type: 'paragraph',
            text: 'We’re finalizing a major update for Meduzellar, bringing better performance, a new design, and powerful features for our global community.',
          },
        ],
        media: { kind: 'brand', alt: 'The Meduzellar logo over a glowing horizon' },
        reactions: [
          { emoji: '👍', label: 'Thumbs up', count: 128 },
          { emoji: '🔥', label: 'Fire', count: 42 },
          { emoji: '❤️', label: 'Heart', count: 18 },
        ],
        views: 2430,
      },
    ],
  },
  {
    kind: 'channel',
    id: 'product-updates',
    name: 'Product Updates',
    time: '19:16',
    preview: 'Marketplace improvements',
    unread: 0,
    dayLabel: 'Today',
    role: 'owner',
    discussion: true,
    subscribers: 486,
    subscribed: true,
    icon: 'broadcast',
    publications: [
      {
        id: 'u1',
        time: '19:16',
        title: 'Marketplace improvements',
        blocks: [
          {
            type: 'paragraph',
            text: 'Seller pages load faster, and search now understands product categories.',
          },
        ],
        reactions: [{ emoji: '👍', label: 'Thumbs up', count: 34 }],
        views: 812,
      },
    ],
  },
  {
    kind: 'channel',
    id: 'tech-and-ai',
    name: 'Tech & AI',
    time: '17:46',
    preview: 'Latest in AI and development',
    muted: true,
    unread: 0,
    dayLabel: 'Today',
    role: 'subscriber',
    discussion: true,
    subscribers: 3920,
    subscribed: true,
    icon: 'chip',
    publications: [
      {
        id: 't1',
        time: '17:46',
        title: 'Latest in AI and development',
        blocks: [
          {
            type: 'paragraph',
            text: 'This week: on-device translation, faster code review, and what changed in accessibility guidelines.',
          },
        ],
        reactions: [
          { emoji: '👍', label: 'Thumbs up', count: 96 },
          { emoji: '🔥', label: 'Fire', count: 21 },
        ],
        views: 5110,
      },
    ],
  },
  {
    kind: 'group',
    id: 'design-team',
    name: 'Design Team',
    time: '17:41',
    preview: 'Anna: New assets uploaded.',
    unread: 0,
    dayLabel: 'Today',
    role: 'owner',
    membersCanInvite: true,
    memberCount: 6,
    icon: 'palette',
    members: [{ id: 'anna', name: 'Anna Petrosyan', online: true }],
    messages: [
      {
        id: 'd1',
        from: 'anna',
        time: '17:41',
        blocks: [{ type: 'paragraph', text: 'New assets uploaded.' }],
      },
    ],
  },
  {
    kind: 'group',
    id: 'community',
    name: 'Community',
    mark: 'CO',
    time: '13:06',
    preview: 'Lilit: Welcome to everyone who joined this week!',
    unread: 0,
    dayLabel: 'Today',
    role: 'member',
    membersCanInvite: false,
    memberCount: 248,
    icon: 'community',
    members: [{ id: 'lilit', name: 'Lilit Hakobyan', online: false }],
    messages: [
      {
        id: 'c1',
        from: 'lilit',
        time: '13:06',
        blocks: [{ type: 'paragraph', text: 'Welcome to everyone who joined this week!' }],
      },
    ],
  },
];

/** Listed with the chats, outside the preview folder's set. */
export const savedMessages: SavedConversation = {
  kind: 'saved',
  id: 'saved-messages',
  name: 'Saved Messages',
  time: 'Mon',
  preview: 'Keep notes and forwarded messages here.',
  unread: 0,
  dayLabel: 'Monday',
  pinned: true,
  messages: [
    {
      id: 's1',
      from: 'me',
      time: '09:12',
      read: true,
      blocks: [{ type: 'paragraph', text: 'Keep notes and forwarded messages here.' }],
    },
  ],
};

/** The sample chats the list shows beside real private ones (the assistant has its own page). */
export const listedSamples: Conversation[] = [
  savedMessages,
  ...fixtureConversations.filter((conversation) => conversation.kind !== 'ai'),
];

/**
 * A direct chat with each sample person of the prototype's network, which profiles, Discover, jobs
 * and notifications open. It starts empty, is not in the chat list or the preview folder, and what
 * you write stays on this screen.
 */
export const personSamples: PrivateConversation[] = Object.values(people)
  .filter((person) => person.id !== me.id)
  .map((person) => ({
    kind: 'private',
    sample: true,
    id: person.id,
    name: person.name,
    time: '',
    preview: '',
    unread: 0,
    dayLabel: 'Today',
    peer: { id: person.id, name: person.name },
    messages: [],
  }));

export function findConversation(id: string): Conversation | undefined {
  return [savedMessages, ...fixtureConversations, ...personSamples].find(
    (conversation) => conversation.id === id,
  );
}

/** Display names for message senders across the fixtures. */
export const fixturePeople: Record<string, string> = {
  arman: 'Arman Grigoryan',
  anna: 'Anna Petrosyan',
  lilit: 'Lilit Hakobyan',
  assistant: 'Meduzellar AI',
};
