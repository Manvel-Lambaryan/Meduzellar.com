import { people, personById, type Person } from './people';
import { createStore, toggled } from './store';

export { projectById, projects, type Project } from './projects';

export type Comment = { author: string; text: string };
export type Post = {
  id: string;
  author: string;
  when: string;
  text: string;
  /** Phones end the first post one sentence earlier. */
  phoneText?: string;
  project?: string;
  tags?: string[];
  likes: number;
  comments: Comment[];
};

export const posts: Post[] = [
  {
    id: 'relay-kit-release',
    author: 'david-chen',
    when: '2h',
    text: 'I released a small open-source toolkit for reliable event delivery. The goal is to make distributed systems a little easier to build. Feedback is welcome!',
    phoneText:
      'I released a small open-source toolkit for reliable event delivery. The goal is to make distributed systems a little easier to build.',
    project: 'relay-kit',
    likes: 38,
    comments: [
      {
        author: 'ani-melkonyan',
        text: 'The retry defaults look sensible. Trying it this week.',
      },
    ],
  },
  {
    id: 'design-system',
    author: 'ani-melkonyan',
    when: '5h',
    text: 'A useful design system is not just a component library. The most valuable work is making decisions understandable and consistent across the whole product.',
    likes: 24,
    comments: [],
  },
  {
    id: 'resilient-apis',
    author: 'daniel-okafor',
    when: '1d',
    text: 'Looking for developers who care about resilient APIs and honest engineering documentation. Let’s build something practical together.',
    tags: ['Collaboration', 'Node.js', 'TypeScript'],
    likes: 12,
    comments: [],
  },
];

export type SavedKind = 'Posts' | 'Jobs' | 'People' | 'Projects';
export type SavedItem = { id: string; kind: SavedKind; date: string };

/** What can be saved, with its row in the Saved list. */
export const savable: Record<
  string,
  { kind: SavedKind; title: string; text: string; href: string }
> = {
  'post:relay-kit-release': {
    kind: 'Posts',
    title: 'David Chen: a toolkit for reliable event delivery',
    text: 'Post with the relay-kit repository',
    href: '/network#relay-kit-release',
  },
  'post:design-system': {
    kind: 'Posts',
    title: 'Ani Melkonyan: decisions behind a design system',
    text: 'Post',
    href: '/network#design-system',
  },
  'post:resilient-apis': {
    kind: 'Posts',
    title: 'Daniel Okafor: resilient APIs and honest documentation',
    text: 'Post about collaboration',
    href: '/network#resilient-apis',
  },
  'person:david-chen': {
    kind: 'People',
    title: 'David Chen',
    text: 'Senior software engineer, Northline Software',
    href: '/network/profiles/david-chen',
  },
  'project:relay-kit': {
    kind: 'Projects',
    title: 'relay-kit',
    text: 'A lightweight event layer for distributed applications',
    href: '/network/projects/relay-kit',
  },
  'project:go-observe': {
    kind: 'Projects',
    title: 'go-observe',
    text: 'Simple observability tools for Go services',
    href: '/network/projects/go-observe',
  },
};

type NetworkState = {
  connections: string[];
  requests: string[];
  following: string[];
  followers: string[];
  /** Connection requests this person sent. */
  sent: string[];
  saved: { id: string; date: string }[];
  liked: string[];
  comments: Record<string, Comment[]>;
  posts: Post[];
  interested: string[];
};

export const network = createStore<NetworkState>('network', {
  connections: ['ani-melkonyan', 'leo-kim', 'nora-bell', 'leon-vogel', 'priya-raman'],
  requests: ['tigran-avetisyan'],
  following: ['daniel-okafor', 'company:kestrel-studio', 'company:orbit-works'],
  followers: ['daniel-okafor', 'yuki-tanaka'],
  sent: [],
  saved: [
    { id: 'post:relay-kit-release', date: 'Dec 20' },
    { id: 'job:product-designer', date: 'Dec 18' },
    { id: 'job:ux-researcher', date: 'Dec 15' },
    { id: 'person:david-chen', date: 'Dec 20' },
    { id: 'project:relay-kit', date: 'Dec 20' },
    { id: 'project:go-observe', date: 'Dec 2' },
  ],
  liked: [],
  comments: {},
  posts: [],
  interested: [],
});

export const toggleSaved = (id: string) =>
  network.set(({ saved }) => ({
    saved: saved.some((item) => item.id === id)
      ? saved.filter((item) => item.id !== id)
      : [{ id, date: 'today' }, ...saved],
  }));

export const toggleFollow = (id: string) =>
  network.set(({ following }) => ({ following: toggled(following, id) }));

export const toggleConnect = (id: string) =>
  network.set(({ sent }) => ({ sent: toggled(sent, id) }));

export const answerRequest = (id: string, accept: boolean) =>
  network.set(({ requests, connections }) => ({
    requests: requests.filter((other) => other !== id),
    connections: accept ? [id, ...connections] : connections,
  }));

/** The word on the Connect button for this person, once it was pressed. */
export function connectLabel(state: NetworkState, id: string) {
  if (!state.sent.includes(id)) return 'Connect';
  return state.connections.includes(id) ? 'Connected' : 'Requested';
}

export const discoverable: Person[] = [
  people.david,
  people.ani,
  people.leo,
  people.tigran,
  people.nora,
];

export const mustPerson = (id: string): Person => personById(id) ?? people.mira;
