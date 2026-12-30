import { day, hasWork, type Draft } from './rules';

type RecoveryMedia = { id: string; state: string; received: number; bytes: number };
export type LocalDraft = {
  id: string;
  version: number;
  at: number;
  body: Draft;
  cloudMedia?: RecoveryMedia[];
};
export type CommentDraft = { id: string; text: string; code: string; at: number };
type Notebook = { posts: LocalDraft[]; comments: CommentDraft[] };
export function readNotes(key: string, now: number): Notebook {
  const raw = sessionStorage.getItem(key);
  if (!raw) return { posts: [], comments: [] };
  const data: Notebook = JSON.parse(raw);
  if (!Array.isArray(data.posts) || !Array.isArray(data.comments))
    throw Error('Storage unavailable');
  const posts = data.posts.filter(
    (x) => x.at > now - 60 * day && (hasWork(x.body) || !!x.cloudMedia?.length),
  );
  const comments = data.comments.filter((x) => x.at > now - day);
  if (posts.length !== data.posts.length || comments.length !== data.comments.length)
    sessionStorage.setItem(key, JSON.stringify({ posts, comments }));
  return { posts, comments };
}
export function saveLocal(key: string, record: LocalDraft, remove = false) {
  const data = readNotes(key, Date.now());
  const old = data.posts.find((d) => d.id === record.id);
  if ((old?.version ?? 0) !== record.version) return { kind: 'conflict' as const, old };
  if (!remove && !old && data.posts.length >= 50) return { kind: 'full' as const };
  const updated = { ...record, version: record.version + 1, at: Date.now() };
  data.posts = data.posts.filter((d) => d.id !== record.id);
  if (!remove && (hasWork(record.body) || !!record.cloudMedia?.length)) data.posts.unshift(updated);
  sessionStorage.setItem(key, JSON.stringify(data));
  return { kind: 'stored' as const, updated, posts: data.posts };
}
export function saveComment(key: string, id: string, text: string, code: string) {
  const data = readNotes(key, Date.now());
  data.comments = data.comments.filter((x) => x.id !== id);
  if (text.trim() || code.trim()) {
    if (data.comments.length >= 20) return false;
    data.comments.unshift({ id, text, code, at: Date.now() });
  }
  sessionStorage.setItem(key, JSON.stringify(data));
  return true;
}
