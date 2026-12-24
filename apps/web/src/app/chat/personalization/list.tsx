import { createContext, useState, type KeyboardEvent } from 'react';
import { Icon, type IconName } from '../icons';
import { extensionOf, fileIcon } from '../live/files';
import type { ConversationView } from '../live/api';
import type { Conversation } from '../model';
import { toggle } from '../folders/folder-state';
import s from './sidebar.module.css';

export const orders = [
  'Default order',
  'Most recent activity',
  'Oldest activity',
  'Name A–Z',
  'Name Z–A',
  'Unread first',
] as const;
export const switches = {
  previews: 'Show message previews',
  time: 'Show timestamps',
  types: 'Show conversation type icons',
  unread: 'Show unread indicators',
  online: 'Show online indicators',
};
export const defaults = {
  density: 'Default',
  avatar: 'Default' as 'Default' | 'Small' | 'Large',
  previews: true,
  time: true,
  types: false,
  unread: true,
  online: true,
};
function initial(owner: string | undefined) {
  return {
    owner,
    appearance: defaults,
    sort: orders[0] as (typeof orders)[number],
    recent: [] as string[],
    last: null as string | null,
    selection: null as string[] | null,
  };
}
export function useList(owner: string | undefined, opened: string | null, preview: boolean) {
  const [state, set] = useState(() => initial(owner));
  const patch = (changes: Partial<typeof state>) => set((old) => ({ ...old, ...changes }));
  if (owner !== state.owner) set(initial(owner));
  else if (preview && state.selection) patch({ selection: null });
  else if (!preview && state.last !== opened)
    patch({
      last: opened,
      recent: opened
        ? [opened, ...state.recent.filter((id) => id !== opened)].slice(0, 8)
        : state.recent,
    });
  return {
    ...state,
    patch,
    check: (id: string) => patch({ selection: toggle(state.selection ?? [], id) }),
  };
}
export type ListState = ReturnType<typeof useList>;
export const ListContext = createContext<ListState | null>(null);

export function ordered(
  rows: Conversation[],
  live: ReadonlyMap<string, ConversationView>,
  sort: ListState['sort'],
) {
  if (sort === 'Default order') return rows;
  return [...rows].sort((a, b) => {
    const x = live.get(a.id),
      y = live.get(b.id);
    if (!x || !y) return 0;
    if (x.pinnedAt || y.pinnedAt) return Number(!!y.pinnedAt) - Number(!!x.pinnedAt);
    if (sort === 'Unread first')
      return Number(y.unread > 0 || !!y.markedUnread) - Number(x.unread > 0 || !!x.markedUnread);
    if (sort === 'Name A–Z' || sort === 'Name Z–A')
      return (
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) *
        (sort === 'Name A–Z' ? 1 : -1)
      );
    const t = Date.parse(x.lastMessageAt ?? ''),
      u = Date.parse(y.lastMessageAt ?? '');
    if (!Number.isFinite(t) || !Number.isFinite(u))
      return Number(Number.isFinite(u)) - Number(Number.isFinite(t));
    return (t - u) * (sort === 'Most recent activity' ? -1 : 1);
  });
}

function indicator(item: ConversationView): [IconName, string] | null {
  const msg = item.lastMessage;
  if (!msg || msg.state === 'DELETED') return null;
  if (msg.kind === 'voice') return ['mic', 'Voice message'];
  if (msg.kind === 'text')
    return /https?:\/\//i.test(msg.text ?? '') ? ['paperclip', 'Link'] : ['chat', 'Text'];
  if (msg.kind !== 'media') return null;
  const file = msg.attachments?.[0];
  if (!file) return null;
  if (file.kind === 'image') return ['image', extensionOf(file.name) === 'gif' ? 'GIF' : 'Photo'];
  if (file.kind === 'video') return ['video', 'Video'];
  if (file.kind === 'audio') return ['music', 'Audio'];
  const icon = fileIcon(file.name);
  return [icon, icon === 'file' ? 'File' : 'Document'];
}
export function PreviewText({
  live,
  text,
  selected,
  icons,
}: {
  live: ConversationView | undefined;
  text: string;
  selected: boolean;
  /** Show what kind of message it is ("Show conversation type icons"). */
  icons?: boolean | undefined;
}) {
  if (!live || text === 'typing…') return <>{text}</>;
  if (!selected && live.draft?.text.trim() && text.startsWith('Draft: '))
    return (
      <>
        <strong className={s.draft}>Draft</strong>
        {text.slice(7)}
      </>
    );
  const meta = icons ? indicator(live) : null;
  return (
    <>
      {meta && (
        <span className={s.type} title={meta[1]} role="img" aria-label={meta[1]}>
          <Icon name={meta[0]} />
          {meta[1] === 'GIF' ? ' GIF' : null}
        </span>
      )}
      {text}
    </>
  );
}
export function moveFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const target = event.target as HTMLElement;
  const group = target.closest('[data-chat-arrows]');
  if (!group) return;
  const selector = group.hasAttribute('data-chat-filters') ? 'button' : '[data-chat-entry]';
  const entries = Array.from(group.querySelectorAll<HTMLElement>(selector));
  const i = entries.indexOf(target);
  if (i < 0) return;
  const delta =
    event.key === 'ArrowDown' || event.key === 'ArrowRight'
      ? 1
      : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
        ? -1
        : 0;
  if (!delta) return;
  event.preventDefault();
  entries[(i + delta + entries.length) % entries.length]?.focus();
}
