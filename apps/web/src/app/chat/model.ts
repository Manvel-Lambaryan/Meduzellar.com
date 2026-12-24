/**
 * Chat UI model: one shape for the four conversation kinds, and the rules that decide which
 * controls a viewer gets. The UI asks these functions; it never decides by kind on its own.
 *
 * These are presentation rules only. The Messenger API enforces every permission for real
 * private chats (AGENTS.md security invariants); this module only mirrors its answers.
 */

export type ConversationKind = 'private' | 'group' | 'channel' | 'ai' | 'saved';

export type GroupRole = 'owner' | 'admin' | 'member';
export type ChannelRole = 'owner' | 'admin' | 'subscriber';

export type Person = {
  id: string;
  name: string;
  online?: boolean;
};

export type TextBlock =
  { type: 'paragraph'; text: string } | { type: 'checklist'; items: string[] };

export type Message = {
  id: string;
  /** `me` for the viewer, otherwise a Person id. */
  from: string;
  /** Local time, HH:MM. */
  time: string;
  blocks: TextBlock[];
  read?: boolean;
  /** Written in this preview and never sent anywhere. */
  local?: boolean;
};

export type Reaction = { emoji: string; label: string; count: number };

export type Publication = {
  id: string;
  time: string;
  title: string;
  blocks: TextBlock[];
  media?: { kind: 'brand'; alt: string };
  reactions: Reaction[];
  views: number;
  /** Written in this preview and never published. */
  local?: boolean;
};

type Base = {
  id: string;
  name: string;
  /** Last activity, HH:MM, and the preview line in the list. */
  time: string;
  preview: string;
  unread: number;
  dayLabel: string;
  /** Samples only: real chats carry these in the Messenger answer. */
  pinned?: boolean;
  muted?: boolean;
  /** Letters for the avatar when the initials of the name are not them. */
  mark?: string;
};

export type PrivateConversation = Base & {
  kind: 'private';
  peer: Person;
  messages: Message[];
  /** A real conversation from the Messenger API (live/), not a preview fixture. */
  live?: true;
  /** A sample person of the prototype's network: nothing written here reaches anyone. */
  sample?: true;
};

export type GroupConversation = Base & {
  kind: 'group';
  role: GroupRole;
  /** Whether plain members may invite others (a group setting). */
  membersCanInvite: boolean;
  members: Person[];
  memberCount: number;
  icon: 'team' | 'community' | 'palette' | 'layers' | 'support';
  messages: Message[];
};

export type ChannelConversation = Base & {
  kind: 'channel';
  role: ChannelRole;
  /** The channel's discussion setting: subscribers may comment under publications. */
  discussion: boolean;
  subscribers: number;
  subscribed: boolean;
  icon: 'megaphone' | 'broadcast' | 'chip';
  publications: Publication[];
};

export type AiConversation = Base & {
  kind: 'ai';
  messages: Message[];
};

/** Notes to yourself. A sample: there is no server side for it yet. */
export type SavedConversation = Base & {
  kind: 'saved';
  messages: Message[];
};

export type Conversation =
  | PrivateConversation
  | GroupConversation
  | ChannelConversation
  | AiConversation
  | SavedConversation;

export type HeaderAction =
  | 'video-call'
  | 'voice-call'
  | 'add-participant'
  | 'group-settings'
  | 'search'
  | 'notifications'
  | 'new-ai-conversation'
  | 'ai-history'
  | 'ai-settings'
  | 'more';

/** What the bottom of the conversation offers this viewer. */
export type ComposerMode =
  | { kind: 'message'; placeholder: string; translate: boolean }
  | { kind: 'publish'; placeholder: string }
  | { kind: 'comment'; placeholder: string }
  | { kind: 'subscription' }
  | { kind: 'ai'; placeholder: string };

export function canManageGroup(conversation: GroupConversation): boolean {
  return conversation.role === 'owner' || conversation.role === 'admin';
}

export function canAddParticipant(conversation: GroupConversation): boolean {
  return canManageGroup(conversation) || conversation.membersCanInvite;
}

export function canPublish(conversation: ChannelConversation): boolean {
  return conversation.role === 'owner' || conversation.role === 'admin';
}

export function headerActions(conversation: Conversation): HeaderAction[] {
  switch (conversation.kind) {
    case 'private':
      // Two people by definition: no participant management.
      return ['video-call', 'voice-call', 'more'];
    case 'group':
      return [
        'video-call',
        'voice-call',
        ...(canAddParticipant(conversation) ? (['add-participant'] as const) : []),
        ...(canManageGroup(conversation) ? (['group-settings'] as const) : []),
        'more',
      ];
    case 'channel':
      return ['notifications', 'search', 'more'];
    case 'saved':
      return ['search', 'more'];
    case 'ai':
      // An assistant is not a person: no calls, no participants.
      return ['new-ai-conversation', 'ai-history', 'ai-settings', 'more'];
  }
}

export function composerMode(conversation: Conversation): ComposerMode {
  switch (conversation.kind) {
    case 'private':
      return { kind: 'message', placeholder: 'Message', translate: true };
    case 'saved':
      return { kind: 'message', placeholder: 'Message', translate: false };
    case 'group':
      return { kind: 'message', placeholder: 'Message the group…', translate: true };
    case 'channel':
      if (canPublish(conversation))
        return { kind: 'publish', placeholder: `Publish to ${conversation.name}…` };
      return conversation.discussion
        ? { kind: 'comment', placeholder: 'Write a comment…' }
        : { kind: 'subscription' };
    case 'ai':
      return { kind: 'ai', placeholder: 'Ask Meduzellar AI anything…' };
  }
}

/** Second line of the conversation header. */
export function subtitle(conversation: Conversation): { text: string; online?: boolean } {
  switch (conversation.kind) {
    case 'private':
      if (conversation.sample) return { text: 'Sample contact' };
      return conversation.peer.online
        ? { text: 'Online', online: true }
        : { text: 'Offline', online: false };
    // Samples never claim anyone is online: presence is shown only for real people.
    case 'group':
      return { text: `${conversation.memberCount} members · sample` };
    case 'channel':
      return { text: `${formatCount(conversation.subscribers)} subscribers` };
    case 'saved':
      return { text: 'Notes to yourself · sample' };
    case 'ai':
      return { text: 'Sample assistant' };
  }
}

export type Filter = 'all' | 'private' | 'groups' | 'channels';

export function matchesFilter(conversation: Conversation, filter: Filter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'private':
      return conversation.kind === 'private' || conversation.kind === 'saved';
    case 'groups':
      return conversation.kind === 'group';
    case 'channels':
      return conversation.kind === 'channel';
  }
}

export function matchesQuery(conversation: Conversation, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return true;
  return [conversation.name, conversation.preview].some((text) =>
    text.toLocaleLowerCase().includes(needle),
  );
}

export function formatCount(value: number): string {
  if (value < 1000) return String(value);
  if (value < 10_000) return value.toLocaleString('en-US');
  return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}K`;
}

/** Compact view counts, as on channel publications (2,430 → 2.4K). */
export function formatViews(value: number): string {
  return value < 1000 ? String(value) : `${(value / 1000).toFixed(1).replace(/\.0$/, '')}K`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0]![0], parts.at(-1)![0]] : [parts[0]?.[0]];
  return letters.filter(Boolean).join('').toLocaleUpperCase();
}

export function plainText(blocks: TextBlock[]): string {
  return blocks
    .map((block) =>
      block.type === 'paragraph' ? block.text : block.items.map((item) => `• ${item}`).join('\n'),
    )
    .join('\n');
}
