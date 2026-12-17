import { createContext, useState } from 'react';
import type { Conversation } from '../model';

export type Entry = { chat: Conversation; archived: boolean; unread: boolean };
export const icons = {
  Folder: 'M2 6V4h7l3 3h10v13H2Z',
  Briefcase: 'M3 7h18v13H3ZM9 7V4h6v3M3 12h18M12 11v3',
  Users: 'M15 21v-2a6 5 0 0 0-12 0v2M9 4a4 4 0 1 0 .01 0M16 5a4 4 0 0 1 0 7M17 15q5 0 5 6',
  Code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 3l-4 18',
  Building: 'M5 21V3h14v18ZM9 7h1m4 0h1M9 11h1m4 0h1m-5 10v-5h4v5',
  Star: 'm12 2 3 6.5 7 1-5 5 1 7-6-3.5-6 3.5 1-7-5-5 7-1Z',
  Graduation: 'm2 9 10-5 10 5-10 5ZM6 11v6q6 5 12 0v-6M22 9v8',
  Message: 'M3 4h18v13H9l-6 4ZM7 9h10M7 13h6',
};
export const colors = {
  Sapphire: '#3579ee',
  Teal: '#109588',
  Violet: '#9167eb',
  Rose: '#da547a',
  Amber: '#ce851b',
};
export type Folder = {
  id: string;
  name: string;
  icon: keyof typeof icons;
  color: keyof typeof colors;
  ids: string[];
  excluded: string[];
  rules: string[];
  hideArchive: boolean;
};
export function blank(): Folder {
  return {
    id: '',
    name: '',
    icon: 'Folder',
    color: 'Sapphire',
    ids: [],
    excluded: [],
    rules: [],
    hideArchive: false,
  };
}
export function contains(f: Folder, { chat, archived, unread }: Entry) {
  return (
    !(archived && f.hideArchive) &&
    !f.excluded.includes(chat.id) &&
    (f.ids.includes(chat.id) ||
      f.rules.includes(chat.kind) ||
      (unread && f.rules.includes('unread')))
  );
}
export function toggle(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id];
}
export function membership(f: Folder, e: Entry, add: boolean) {
  const id = e.chat.id;
  const clean = {
    ...f,
    ids: f.ids.filter((i) => i !== id),
    excluded: f.excluded.filter((i) => i !== id),
  };
  if (add) return contains(clean, e) ? clean : { ...clean, ids: [...clean.ids, id] };
  return contains(clean, e) ? { ...clean, excluded: [...clean.excluded, id] } : clean;
}
type Dialog =
  | { kind: 'edit'; folder: Folder; focus?: string }
  | { kind: 'delete' | 'order'; folder: Folder }
  | { kind: 'saved' }
  | { kind: 'assign'; id: string };
function initial(owner: string | undefined) {
  return {
    owner,
    folders: [] as Folder[],
    favorites: [] as string[],
    active: '',
    query: '',
    open: false,
    dialog: null as Dialog | null,
  };
}
export function useFolders(owner: string | undefined, entries: Entry[]) {
  const [state, set] = useState(() => initial(owner));
  if (owner !== state.owner) set(initial(owner));
  const patch = (next: Partial<typeof state>) => set((old) => ({ ...old, ...next }));
  const { folders, active, favorites, query } = state;
  const selected = folders.find((f) => f.id === active);
  const starred = entries.filter((e) => favorites.includes(e.chat.id));
  const unread = entries.filter((e) => e.unread && !e.archived);
  const members = selected
    ? entries.filter((e) => contains(selected, e))
    : active === 'unread'
      ? unread
      : starred;
  const results = members
    .filter((e) => e.chat.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .map((e) => e.chat);
  return {
    ...state,
    patch,
    entries,
    selected,
    results,
    starred,
    unread,
    select: (active: string) => patch({ active, query: '' }),
  };
}
export type Manager = ReturnType<typeof useFolders>;
export const Organization = createContext<Manager | null>(null);
