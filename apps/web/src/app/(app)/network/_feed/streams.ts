import { day, fold } from './rules';
export const streams = ['Recommended', 'Latest', 'Following', 'Projects'] as const;
export type Stream = (typeof streams)[number];
export type Entry = {
  id: string;
  author: string;
  office: boolean;
  name: string;
  username: string;
  title: string;
  text: string;
  topic: string[];
  skills: string[];
  technology: string[];
  project?: string | undefined;
  owner?: string | undefined;
  created: number;
  likes: number;
  comments: number;
  types: string[];
  format: string;
  language: string;
};
export type Signals = {
  me: string;
  following: string[];
  connected: string[];
  skills: string[];
  interests: string[];
  hidden: string[];
  weights: Record<string, number>;
  actions: {
    at: number;
    topic: string;
    kind: 'view' | 'read' | 'react' | 'comment' | 'save' | 'repost' | 'follow';
  }[];
};
export const initialQuery = () => ({
  q: '',
  types: [] as string[],
  author: '',
  people: '',
  range: '',
  from: '',
  to: '',
  format: [] as string[],
  topic: '',
  technology: '',
  language: '',
  sort: '',
});
export type Query = ReturnType<typeof initialQuery>;
const words = (e: Entry) =>
  fold([e.name, e.username, e.title, e.text, ...e.topic, ...e.technology, ...e.skills].join(' '));
export const unique = <T extends { id: string }>(rows: T[]) => {
  const seen = new Set<string>();
  return rows.filter((x) => !seen.has(x.id) && seen.add(x.id));
};
export function inStream(e: Entry, stream: Stream, s: Signals) {
  if (s.hidden.includes(e.id)) return false;
  const project = e.project && s.following.includes('project:' + e.project);
  if (stream === 'Following') return !!project || s.following.includes(e.author);
  if (stream === 'Projects')
    return !!e.project && (!!project || e.owner === s.me || s.following.includes(e.owner ?? ''));
  return true;
}
const includes = (list: string[], value: string) =>
  !value || list.some((t) => fold(t) === fold(value));
export function match(e: Entry, q: Query, now: number) {
  const text = words(e),
    since = new Date(now);
  since.setHours(0, 0, 0, 0);
  if (q.range === 'today' && e.created < since.getTime()) return false;
  if (['7', '30', '365'].includes(q.range) && e.created < now - Number(q.range) * day) return false;
  if (
    q.range === 'custom' &&
    ((q.from && e.created < +new Date(q.from + 'T00:00:00')) ||
      (q.to && e.created > +new Date(q.to + 'T23:59:59.999')))
  )
    return false;
  return (
    fold(q.q)
      .replace(/[#@]/g, '')
      .split(/\s+/)
      .every((part) => text.includes(part)) &&
    (!q.author || q.author === e.author) &&
    (!q.people || e.office === (q.people === 'Offices')) &&
    (!q.types.length || q.types.some((t) => e.types.includes(t))) &&
    (!q.format.length || q.format.includes(e.format)) &&
    includes(e.topic, q.topic) &&
    includes(e.technology, q.technology) &&
    (!q.language || e.language === q.language)
  );
}
const strength = { view: 0.1, read: 0.45, react: 0.5, comment: 0.6, save: 1, repost: 1, follow: 1 };
export function select<T extends Entry>(
  entries: T[],
  stream: Stream,
  q: Query,
  s: Signals,
  now: number,
) {
  const recommended = stream === 'Recommended' && !q.q.trim() && !q.sort;
  const eligible = unique(entries.filter((e) => inStream(e, stream, s) && match(e, q, now)));
  const ranked = eligible.map((item) => {
    const { author, project, topic, skills, created, types } = item;
    const reasons: string[] = [];
    const follow = s.following.includes(author),
      connection = s.connected.includes(author),
      tracked = project && s.following.includes('project:' + project);
    const skilled = skills.some((x) => s.skills.includes(x)),
      interested = topic.some((x) => s.interests.includes(x));
    const preference = [...topic, ...types].reduce((n, t) => n + (s.weights[t] ?? 0), 0);
    const learned = s.actions.reduce(
      (n, a) =>
        n +
        (topic.includes(a.topic)
          ? strength[a.kind] * Math.pow(0.5, Math.max(0, now - a.at) / (14 * day))
          : 0),
      0,
    );
    const fresh = 1 / (1 + Math.max(0, (now - created) / day));
    const quality = Math.min(1, Math.log1p(item.likes + item.comments * 2) / 6);
    let score = fresh + quality * 0.4 + preference * 2 + Math.min(learned, 3);
    if (follow) {
      score += 3;
      reasons.push('You follow this author.');
    }
    if (tracked) {
      score += 3;
      reasons.push('You follow this project.');
    }
    if (connection) {
      score += 2;
      reasons.push('You are connected.');
    }
    if (skilled) {
      score += 1.5;
      reasons.push('You have skills in common.');
    }
    if (interested || preference > 0) {
      score += 1;
      reasons.push('Matches your interests.');
    }
    if (learned > 0) reasons.push('You interacted with similar posts.');
    const bucket =
      follow || tracked || connection || interested || preference > 0
        ? 0
        : skilled || learned > 0
          ? 1
          : 2;
    if (!reasons.length) reasons.push('Discover a new author.');
    const term = fold(q.q).replace(/^[#@]/, '');
    const search =
      (fold(item.title).includes(term) ? 3 : 0) +
      (topic.some((x) => fold(x).includes(term)) ? 2 : 0) +
      (fold(item.text).includes(term) ? 1 : 0) +
      fresh;
    return { item, score, bucket, search, reasons: recommended ? reasons.slice(0, 3) : [] };
  });
  if (!recommended)
    return ranked.sort((a, b) => {
      const order =
        q.sort === 'Most reactions'
          ? b.item.likes - a.item.likes
          : q.sort === 'Most discussed'
            ? b.item.comments - a.item.comments
            : q.sort === 'Most relevant' || (!q.sort && q.q.trim())
              ? b.search - a.search
              : 0;
      return order || b.item.created - a.item.created || a.item.id.localeCompare(b.item.id);
    });
  ranked.sort((a, b) => b.score - a.score || b.item.created - a.item.created);
  const result: typeof ranked = [];
  const cadence = [0, 0, 1, 0, 0, 2, 0, 0, 1, 0];
  while (ranked.length) {
    const preferred = cadence[result.length % 10];
    const diverse = (r: (typeof ranked)[number]) =>
      !(result.length >= 2 && result.slice(-2).every((p) => p.item.author === r.item.author)) &&
      !(
        r.item.topic[0] &&
        result.length >= 3 &&
        result.slice(-3).every((p) => p.item.topic[0] === r.item.topic[0])
      );
    let index = ranked.findIndex((r) => r.bucket === preferred && diverse(r));
    if (index < 0) index = ranked.findIndex(diverse);
    result.push(ranked.splice(Math.max(0, index), 1)[0]!);
  }
  return result;
}
export function historyFor(history: { text: string; at: number }[], now: number, query = '') {
  return unique(
    [...(query.trim() ? [{ text: query.trim(), at: now }] : []), ...history]
      .filter((x) => x.at > now - 30 * day)
      .map((x) => ({ ...x, id: fold(x.text) })),
  )
    .slice(0, 20)
    .map(({ text, at }) => ({ text, at }));
}
