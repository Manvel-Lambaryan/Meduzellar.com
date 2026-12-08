import type { Conversation } from './model';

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
    time: '17:56',
    preview: 'Deployment is ready.',
    unread: 1,
    dayLabel: 'Today',
    role: 'admin',
    membersCanInvite: false,
    memberCount: 12,
    onlineCount: 4,
    icon: 'team',
    members: [
      { id: 'arman', name: 'Arman Grigoryan', online: true },
      { id: 'anna', name: 'Anna Petrosyan', online: true },
    ],
    messages: [
      {
        id: 'g1',
        from: 'arman',
        time: '18:20',
        blocks: [{ type: 'paragraph', text: 'Hi! 👋\nHow is the homepage going?' }],
      },
      {
        id: 'g2',
        from: 'me',
        time: '18:28',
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
        time: '18:42',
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
    time: '18:30',
    preview: 'Platform update: New features…',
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
        time: '18:30',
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
    time: '17:56',
    preview: 'Marketplace improvements…',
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
        time: '17:56',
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
    time: '16:20',
    preview: 'Latest in AI and development…',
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
        time: '16:20',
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
    time: '16:20',
    preview: 'New assets uploaded.',
    unread: 0,
    dayLabel: 'Today',
    role: 'owner',
    membersCanInvite: true,
    memberCount: 6,
    onlineCount: 2,
    icon: 'palette',
    members: [{ id: 'anna', name: 'Anna Petrosyan', online: true }],
    messages: [
      {
        id: 'd1',
        from: 'anna',
        time: '16:20',
        blocks: [{ type: 'paragraph', text: 'New assets uploaded.' }],
      },
    ],
  },
  {
    kind: 'group',
    id: 'community',
    name: 'Community',
    time: '11:37',
    preview: 'New member joined.',
    unread: 0,
    dayLabel: 'Today',
    role: 'member',
    membersCanInvite: false,
    memberCount: 248,
    onlineCount: 31,
    icon: 'community',
    members: [{ id: 'lilit', name: 'Lilit Hakobyan', online: false }],
    messages: [
      {
        id: 'c1',
        from: 'lilit',
        time: '11:37',
        blocks: [{ type: 'paragraph', text: 'Welcome to everyone who joined this week!' }],
      },
    ],
  },
];

export function findConversation(id: string): Conversation | undefined {
  return fixtureConversations.find((conversation) => conversation.id === id);
}

/** Display names for message senders across the fixtures. */
export const fixturePeople: Record<string, string> = {
  arman: 'Arman Grigoryan',
  anna: 'Anna Petrosyan',
  lilit: 'Lilit Hakobyan',
  assistant: 'Meduzellar AI',
};
