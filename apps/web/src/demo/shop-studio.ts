/**
 * The sample storefront of the approved Shop Studio screens (PDF 10.1–10.13): its draft, its
 * published versions, its media and its animation settings. Used only when the Marketplace
 * service is not running. Nothing here is uploaded, sent or published anywhere.
 */
import { createStore } from './store';

export const pageIds = ['home', 'shop', 'about'] as const;
export type PageId = (typeof pageIds)[number];
export const pageNames: Record<PageId, string> = { home: 'Home', shop: 'Shop', about: 'About' };

export type Highlight = { icon: string; title: string; text: string };
export type Collection = { title: string; text: string; ids: string[] };
export type Question = { q: string; a: string };
export type Shot = { src: string; caption: string };

export type HeroContent = {
  headline: string;
  text: string;
  button: string;
  showName: boolean;
  align: 'left' | 'centre';
  /** Pixels in the builder; the wide public page draws it a little taller. */
  height: number;
  font: 'display' | 'sans' | 'serif';
  size: 'small' | 'medium' | 'large';
  cover: string;
};

export type BlockContent =
  | ({ kind: 'hero' } & HeroContent)
  | { kind: 'highlights'; items: Highlight[] }
  | { kind: 'featured'; title: string; ids: string[] }
  | { kind: 'grid'; title: string; text: string }
  | { kind: 'collections'; title: string; items: Collection[] }
  /** Live shops: one tile per category with its count. */
  | { kind: 'categories'; title: string }
  | { kind: 'gallery'; title: string; items: Shot[] }
  | { kind: 'text'; title: string; text: string; action: string }
  | { kind: 'image'; src: string; alt: string }
  | { kind: 'button'; label: string }
  | { kind: 'faq'; title: string; items: Question[] }
  | { kind: 'seller'; name: string; role: string; bio: string; email: string }
  /** Live shops: the seller's own announcement. */
  | { kind: 'promo'; title: string; text: string; button: string }
  | { kind: 'divider' };

export type BlockKind = BlockContent['kind'];
export type Block = { id: string; hidden?: boolean | undefined } & BlockContent;

export const themeNames = { ocean: 'Ocean blue', navy: 'Deep navy', graphite: 'Graphite' } as const;
export type ShopTheme = keyof typeof themeNames;

export type ShopDoc = {
  name: string;
  slug: string;
  tagline: string;
  email: string;
  location: string;
  theme: ShopTheme;
  followTheme: boolean;
  messages: boolean;
  followButton: boolean;
  pages: Record<PageId, Block[]>;
};

const shopArt = (name: string) => `/brand/app/shop/${name}.webp`;
export const covers = {
  studio: shopArt('studio-crystal'),
  navy: '/brand/identity/waves-desktop-dark.webp',
  light: '/brand/identity/waves-desktop-light.webp',
};

const hero: Block = {
  id: 'hero',
  kind: 'hero',
  headline: 'Build something extraordinary.',
  text: 'Premium digital products for developers and founders. Beautiful, modern, and built to ship faster.',
  button: 'Explore products',
  showName: true,
  align: 'left',
  height: 320,
  font: 'display',
  size: 'medium',
  cover: covers.studio,
};

const seller: Block = {
  id: 'seller',
  kind: 'seller',
  name: 'Manvel Arakelyan',
  role: 'Studio team, Yerevan',
  bio: 'Manvel Studio designs reusable interfaces, documents the decisions behind them and maintains its releases.',
  email: 'hello@manvel.example',
};

export const sampleDoc: ShopDoc = {
  name: 'Manvel Studio',
  slug: 'manvel',
  tagline: 'Premium digital products for developers and founders.',
  email: 'hello@manvel.example',
  location: 'Yerevan',
  theme: 'ocean',
  followTheme: true,
  messages: true,
  followButton: true,
  pages: {
    home: [
      hero,
      {
        id: 'highlights',
        kind: 'highlights',
        items: [
          { icon: 'code', title: 'Editable source', text: 'Built for modern stacks.' },
          { icon: 'file', title: 'Documentation', text: 'Setup guides included.' },
          { icon: 'help', title: 'Product support', text: 'Get help through your order.' },
        ],
      },
      {
        id: 'featured',
        kind: 'featured',
        title: 'Featured products',
        ids: ['aurora-dashboard-kit', 'starter-ui-pack', 'harbor-admin-template'],
      },
      {
        id: 'collections',
        kind: 'collections',
        title: 'Collections',
        items: [
          {
            title: 'Build a dashboard',
            text: 'Screens and charts for internal tools.',
            ids: ['aurora-dashboard-kit', 'signal-charts-plugin'],
          },
          {
            title: 'Ship an API',
            text: 'Typed endpoints and data models.',
            ids: ['nimbus-api-starter', 'atlas-data-layer'],
          },
          {
            title: 'Design handoff',
            text: 'UI patterns and a portfolio to show them.',
            ids: ['starter-ui-pack', 'north-portfolio'],
          },
        ],
      },
      {
        id: 'gallery',
        kind: 'gallery',
        title: 'Inside the products',
        items: [
          { src: shopArt('aurora-cover'), caption: 'Aurora: revenue overview' },
          { src: shopArt('harbor-cover'), caption: 'Harbor: users and roles' },
          { src: shopArt('starter-pack-cover'), caption: 'Starter UI Pack: get started' },
          { src: shopArt('north-portfolio-cover'), caption: 'North Portfolio: home' },
        ],
      },
      {
        id: 'faq',
        kind: 'faq',
        title: 'Questions before you buy',
        items: [
          {
            q: 'What do I get after buying?',
            a: 'The source files, a licence file and the setup guide. They appear in My Library.',
          },
          {
            q: 'Can I use a product commercially?',
            a: 'Yes, under the licence shown on the product page. It does not allow reselling the source.',
          },
          {
            q: 'How do updates work?',
            a: 'New releases of a product you bought appear in My Library after they pass review.',
          },
          {
            q: 'Where do I get help?',
            a: 'Open the order in the marketplace and send a message to the studio from there.',
          },
        ],
      },
      seller,
    ],
    shop: [
      {
        id: 'grid',
        kind: 'grid',
        title: 'Explore our products',
        text: 'Resources for developers and product teams.',
      },
    ],
    about: [
      {
        ...(hero as Extract<Block, { kind: 'hero' }>),
        id: 'about-hero',
        headline: 'Tools made for builders.',
        text: 'A developer studio creating practical digital products for modern teams.',
        height: 240,
      },
      {
        id: 'story',
        kind: 'text',
        title: 'Our story',
        text: 'Manvel Studio began in Yerevan, Armenia, as a collection of tools for everyday engineering work. Today we build UI systems, templates and APIs for teams around the world.',
        action: '',
      },
      {
        id: 'build',
        kind: 'text',
        title: 'What we build',
        text: 'Premium digital products for developers and founders. We design reusable interfaces, document the decisions behind them and maintain our releases.',
        action: 'View products',
      },
      { ...(seller as Extract<Block, { kind: 'seller' }>), id: 'about-seller' },
    ],
  },
};

export type Version = { number: number; note: string; at: string; doc: ShopDoc };

const firstDoc: ShopDoc = {
  ...sampleDoc,
  pages: {
    ...sampleDoc.pages,
    home: sampleDoc.pages.home
      .filter((block) => block.kind !== 'featured')
      .map((block) => (block.kind === 'hero' ? { ...block, cover: covers.navy } : block)),
  },
};

export type Folder = 'Storefront' | 'Product covers' | 'Backgrounds' | 'Uploads';
export const folders: Folder[] = ['Storefront', 'Product covers', 'Backgrounds', 'Uploads'];
export type MediaItem = {
  id: string;
  name: string;
  src: string;
  width: number;
  height: number;
  kb: number;
  folder: Folder;
  alt: string;
};

const media = (
  name: string,
  width: number,
  height: number,
  kb: number,
  folder: Folder,
  alt: string,
  src = shopArt(name),
): MediaItem => ({ id: name, name: `${name}.webp`, src, width, height, kb, folder, alt });

export const sampleMedia: MediaItem[] = [
  media(
    'studio-crystal',
    1822,
    800,
    61,
    'Storefront',
    'Blue glass letter M standing on a reflective floor',
  ),
  media('aurora-cover', 480, 195, 12, 'Product covers', 'Aurora dashboard screens'),
  media('starter-pack-cover', 476, 195, 11, 'Product covers', 'A users table in an admin kit'),
  media('harbor-cover', 478, 195, 12, 'Product covers', 'Developer starter screens'),
  media('signal-charts-cover', 402, 145, 8, 'Product covers', 'A balance with a rising chart'),
  media('meducli-cover', 395, 143, 8, 'Product covers', 'A terminal creating a project'),
  media('north-portfolio-cover', 394, 139, 9, 'Product covers', 'A portfolio page with mountains'),
  media('nimbus-cover', 397, 142, 9, 'Product covers', 'An API reference page'),
  media('atlas-cover', 402, 145, 8, 'Product covers', 'A balance with a rising chart'),
  media('navy-waves', 1440, 790, 26, 'Backgrounds', 'Blue waves on navy', covers.navy),
  media('light-waves', 1440, 790, 22, 'Backgrounds', 'Pale blue waves on white', covers.light),
];

export const layerIds = ['name', 'headline', 'text', 'button', 'cover'] as const;
export type LayerId = (typeof layerIds)[number];
export const layerNames: Record<LayerId, string> = {
  name: 'Studio name',
  headline: 'Headline',
  text: 'Supporting text',
  button: 'Button',
  cover: 'Cover image',
};
export const presets = ['Fade', 'Fade up', 'Scale in', 'Slide in', 'None'] as const;
export const easings = ['Linear', 'Ease out', 'In and out', 'Spring'] as const;
export type LayerMotion = {
  preset: (typeof presets)[number];
  /** Seconds. */
  start: number;
  length: number;
  /** Pixels. */
  travel: number;
  easing: (typeof easings)[number];
};
export type Motion = { duration: number; loop: boolean; layers: Record<LayerId, LayerMotion> };

const move = (start: number, length: number, preset: LayerMotion['preset']): LayerMotion => ({
  preset,
  start,
  length,
  travel: 24,
  easing: 'Ease out',
});

export const sampleMotion: Motion = {
  duration: 2.4,
  loop: false,
  layers: {
    name: move(0, 0.5, 'Fade'),
    headline: move(0.15, 0.75, 'Fade up'),
    text: move(0.35, 0.7, 'Fade up'),
    button: move(0.6, 0.6, 'Fade up'),
    cover: move(0, 1.6, 'Fade'),
  },
};

export const studioStore = createStore('studio', {
  draft: sampleDoc,
  /** Newest first; the first one is what the public shop shows. */
  versions: [
    {
      number: 2,
      note: 'Featured products and new cover',
      at: '21 Dec 2026, 21:26',
      doc: sampleDoc,
    },
    { number: 1, note: 'First storefront published', at: '18 Dec 2026, 21:26', doc: firstDoc },
  ] as Version[],
  /** Nothing has changed since Save draft. */
  saved: true,
  savedAt: '22 Dec 2026',
  past: [] as ShopDoc[],
  future: [] as ShopDoc[],
  media: sampleMedia,
  motion: sampleMotion,
  developer: true,
  /** The visitor's own choices on the public shop. */
  following: false,
  kept: false,
});

export type StudioState = ReturnType<typeof studioStore.get>;

/** The published shop is the newest version. */
export const liveDoc = (state: Pick<StudioState, 'versions'>) =>
  state.versions[0]?.doc ?? sampleDoc;

let typing: { key: string; at: number } | null = null;

/**
 * Changes the draft and remembers what it was, so it can be undone. Edits with the same `key`
 * that follow each other closely (typing in one field) undo as one step.
 */
export function editDraft(change: (doc: ShopDoc) => ShopDoc, key?: string) {
  const now = Date.now();
  const joined = Boolean(key && typing?.key === key && now - typing.at < 1500);
  typing = key ? { key, at: now } : null;
  studioStore.set((state) => ({
    draft: change(state.draft),
    past: joined && state.past.length ? state.past : [...state.past.slice(-39), state.draft],
    future: [],
    saved: false,
  }));
}

export const undo = () =>
  studioStore.set((state) => {
    typing = null;
    const last = state.past.at(-1);
    if (!last) return {};
    return {
      draft: last,
      past: state.past.slice(0, -1),
      future: [state.draft, ...state.future],
      saved: false,
    };
  });

export const redo = () =>
  studioStore.set((state) => {
    const [next, ...rest] = state.future;
    if (!next) return {};
    return { draft: next, past: [...state.past, state.draft], future: rest, saved: false };
  });

const stamp = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

export const saveDraft = () => studioStore.set({ saved: true, savedAt: stamp.format(new Date()) });

export const blockNames: Record<BlockKind, string> = {
  hero: 'Hero',
  highlights: 'Highlights',
  featured: 'Featured products',
  grid: 'Product grid',
  collections: 'Collections',
  categories: 'Categories',
  gallery: 'Gallery',
  text: 'Text',
  image: 'Image',
  button: 'Button',
  faq: 'FAQ',
  seller: 'Seller info',
  promo: 'Promo',
  divider: 'Divider',
};

export type Change = {
  kind: 'added' | 'changed';
  /** The block it happened to, when there is one. */
  block?: string | undefined;
  page?: PageId | undefined;
  title: string;
  text: string;
  /** For the one-line summary of a version. */
  short: string;
};

/** What a block is called in the history: a text section goes by its own title. */
const titled = (block: Block) =>
  block.kind === 'text' && block.title ? block.title : blockNames[block.kind];

const heroFields: [keyof HeroContent, string, string][] = [
  ['headline', 'Hero headline', 'headline'],
  ['text', 'Hero supporting text', 'supporting text'],
  ['button', 'Hero button label', 'button label'],
  ['cover', 'Hero cover image', 'cover image'],
];

/** How the draft differs from the published shop, in words. */
export function changesBetween(live: ShopDoc, draft: ShopDoc): Change[] {
  const changes: Change[] = [];
  const details = (
    [
      ['name', 'shop name'],
      ['slug', 'shop address'],
      ['tagline', 'short description'],
      ['email', 'support email'],
      ['location', 'location'],
      ['theme', 'colour'],
      ['followTheme', 'theme following'],
      ['messages', 'messages'],
      ['followButton', 'follow button'],
    ] as const
  ).filter(([key]) => live[key] !== draft[key]);
  if (details.length)
    changes.push({
      kind: 'changed',
      title: 'Shop details',
      text: `Changed: ${details.map(([, words]) => words).join(', ')}.`,
      short: 'shop details',
    });

  for (const page of pageIds) {
    const before = live.pages[page];
    const after = draft.pages[page];
    after.forEach((block, index) => {
      const old = before.find((item) => item.id === block.id);
      const name = titled(block);
      if (!old) {
        const previous = after[index - 1];
        changes.push({
          kind: 'added',
          block: block.id,
          page,
          title: `${name} section`,
          text: `A new ${blockNames[block.kind].toLowerCase()} section ${
            previous ? `after ${titled(previous)}` : `at the top of ${pageNames[page]}`
          }.`,
          short: `a ${blockNames[block.kind].toLowerCase()} section`,
        });
        return;
      }
      if (JSON.stringify(old) === JSON.stringify(block)) return;
      const entry = (title: string, text: string, short: string) =>
        changes.push({ kind: 'changed', block: block.id, page, title, text, short });
      if (Boolean(old.hidden) !== Boolean(block.hidden))
        entry(
          `${name} ${block.hidden ? 'hidden' : 'shown'}`,
          `On ${pageNames[page]}.`,
          `${name.toLowerCase()} visibility`,
        );
      if (block.kind === 'hero' && old.kind === 'hero') {
        const words = heroFields.filter(([key]) => old[key] !== block[key]);
        for (const [key, title, short] of words)
          entry(
            title,
            key === 'cover'
              ? 'A different picture.'
              : `“${String(old[key])}” is now “${String(block[key])}”.`,
            short,
          );
        if (
          (['showName', 'align', 'height', 'font', 'size'] as const).some(
            (key) => old[key] !== block[key],
          )
        )
          entry('Hero layout', 'Alignment, size or type changed.', 'hero layout');
        return;
      }
      if (JSON.stringify({ ...old, hidden: false }) !== JSON.stringify({ ...block, hidden: false }))
        entry(`${name} section`, 'Its content changed.', `the ${name.toLowerCase()} section`);
    });
    for (const block of before)
      if (!after.some((item) => item.id === block.id))
        changes.push({
          kind: 'changed',
          page,
          title: `${titled(block)} section removed`,
          text: `Removed from ${pageNames[page]}.`,
          short: `the ${titled(block).toLowerCase()} section removed`,
        });
    const order = (blocks: Block[], other: Block[]) =>
      blocks.filter((block) => other.some((item) => item.id === block.id)).map((block) => block.id);
    if (order(before, after).join() !== order(after, before).join())
      changes.push({
        kind: 'changed',
        page,
        title: 'Sections reordered',
        text: `On ${pageNames[page]}.`,
        short: 'section order',
      });
  }
  return changes;
}

/** "button label and a text section" */
export function summaryOf(changes: Change[]) {
  const words = [...new Set(changes.map((change) => change.short))];
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/** Publishes the draft as the next version. Returns that version, or null with nothing new. */
export function publish(): number | null {
  const state = studioStore.get();
  const changes = changesBetween(liveDoc(state), state.draft);
  if (!changes.length) return null;
  const now = new Date();
  const number = (state.versions[0]?.number ?? 0) + 1;
  const text = summaryOf(changes);
  studioStore.set({
    versions: [
      {
        number,
        note: text.charAt(0).toUpperCase() + text.slice(1),
        at: `${stamp.format(now)}, ${clock.format(now)}`,
        doc: state.draft,
      },
      ...state.versions,
    ],
    saved: true,
  });
  return number;
}

/** Copies a published version into the draft; Undo brings the earlier draft back. */
export function restoreVersion(number: number): boolean {
  const version = studioStore.get().versions.find((entry) => entry.number === number);
  if (version) editDraft(() => version.doc);
  return Boolean(version);
}

/** A published or draft block with a new id, to add to a page. */
export function newBlock(kind: BlockKind): Block {
  const id = `${kind}-${Date.now().toString(36)}-${Math.round(Math.random() * 1e4)}`;
  const home = sampleDoc.pages.home;
  const like = <K extends BlockKind>(wanted: K) =>
    home.find((block) => block.kind === wanted) as Extract<Block, { kind: K }>;
  switch (kind) {
    case 'hero':
      return { ...like('hero'), id };
    case 'highlights':
      return { ...like('highlights'), id };
    case 'featured':
      return { ...like('featured'), id };
    case 'grid':
      return { id, kind, title: 'All products', text: '' };
    case 'collections':
      return { ...like('collections'), id };
    case 'gallery':
      return { ...like('gallery'), id };
    case 'faq':
      return { ...like('faq'), id };
    case 'seller':
      return { ...like('seller'), id };
    case 'text':
      return { id, kind, title: 'New text', text: 'Say something about this part.', action: '' };
    case 'image':
      return { id, kind, src: covers.navy, alt: 'Blue waves on navy' };
    case 'button':
      return { id, kind, label: 'View products' };
    case 'categories':
      return { id, kind, title: 'Shop by category' };
    case 'promo':
      return { id, kind, title: 'New this month', text: '', button: '' };
    case 'divider':
      return { id, kind };
  }
}

/** The blocks of one page, replaced. */
export const withBlocks = (doc: ShopDoc, page: PageId, blocks: Block[]): ShopDoc => ({
  ...doc,
  pages: { ...doc.pages, [page]: blocks },
});

/** One block of one page, changed. */
export const withBlock = (
  doc: ShopDoc,
  page: PageId,
  id: string,
  change: Partial<BlockContent> & { hidden?: boolean | undefined },
): ShopDoc =>
  withBlocks(
    doc,
    page,
    doc.pages[page].map((block) => (block.id === id ? ({ ...block, ...change } as Block) : block)),
  );
