/** Feed domain operations. Inputs must be resolved in the same server transaction as
 * the write. No client claims, network endpoints, persistence or global stores here. */
import { day, pollError, type Audience, type Poll, type Responses } from './rules';
type Action =
  | 'publish'
  | 'comment'
  | 'react'
  | 'repost'
  | 'recommend'
  | 'vote'
  | 'manage'
  | 'save'
  | 'download'
  | 'translate'
  | 'share'
  | 'external'
  | 'report'
  | 'list'
  | 'copy'
  | 'read';
type Actor =
  | { kind: 'guest' }
  | {
      kind: 'person' | 'office';
      id: string;
      employee: string | null;
      active: boolean;
      granted: ReadonlySet<Action>;
    };
type Access = {
  actor: Actor;
  author: string;
  office: boolean;
  authorActive: boolean;
  blocked: boolean;
  connected: boolean;
  following: boolean;
  member: boolean;
  authorRecommends: boolean;
  audience: Audience;
  comments: Responses;
  download: boolean;
  state: 'active' | 'archived' | 'deleted' | 'removed';
};
export function allows(c: Access, action: Action, thoughts = false) {
  const a = c.actor;
  if (!c.author || c.state !== 'active' || c.authorActive !== true || c.blocked !== false)
    return false;
  if (
    c.office
      ? !['Public', 'Followers', 'Office Members'].includes(c.audience)
      : !['Public', 'Followers', 'Connections', 'Only Me'].includes(c.audience)
  )
    return false;
  if (a.kind === 'guest')
    return c.audience === 'Public' && ['read', 'copy', 'external'].includes(action);
  if (
    !['office', 'person'].includes(a.kind) ||
    !a.active ||
    !a.id ||
    !a.granted.has('read') ||
    !a.granted.has(action) ||
    (a.kind === 'office' && !a.employee)
  )
    return false;
  const self = a.id === c.author && c.office === (a.kind === 'office');
  const follower = c.following || (c.office && c.member);
  if (
    !self &&
    !(
      c.audience === 'Public' ||
      (c.audience === 'Connections' && c.connected) ||
      (c.audience === 'Followers' && follower) ||
      (c.audience === 'Office Members' && c.member)
    )
  )
    return false;
  switch (action) {
    case 'publish':
    case 'manage':
      return self;
    case 'recommend':
      return c.authorRecommends;
    case 'react':
    case 'report':
      return !self;
    case 'download':
      return self || c.download;
    case 'external':
      return c.audience === 'Public';
    case 'repost':
      return c.audience === 'Public' && (!self || thoughts);
    case 'share':
      return c.audience !== 'Only Me';
    case 'comment':
      return (
        c.comments === 'Everyone' ||
        (c.comments === 'Followers' && follower) ||
        (c.comments === 'Connections' && c.connected) ||
        (c.comments === 'Connections or followers' && (c.connected || follower))
      );
    case 'vote':
    case 'save':
    case 'read':
    case 'copy':
    case 'translate':
    case 'list':
      return true;
    default:
      return false;
  }
}
export function visiblePage<T>(
  rows: T[],
  access: (row: T) => Access,
  order: (eligible: T[]) => T[],
  guest: boolean,
  offset: number,
  weak = false,
) {
  const eligible = rows.filter((row) => {
    const c = access(row);
    return (c.actor.kind === 'guest') === guest && allows(c, 'read');
  });
  const ordered = order(eligible).filter((r) => eligible.includes(r));
  const unique = Array.from(new Set(ordered)).slice(0, guest ? 10 : undefined);
  const end = offset + (weak ? 5 : 10);
  if (!Number.isSafeInteger(offset) || offset < 0) throw Error('Invalid cursor');
  return { items: unique.slice(offset, end), next: end < unique.length ? end : null };
}
export type Ballot = {
  poll: Poll;
  deadline: number;
  locked: boolean;
  votes: ReadonlyMap<string, number[]>;
  version: number;
};
export function createBallot(poll: Poll, now: number): Ballot {
  if (pollError(poll) || !Number.isFinite(now)) throw Error('Invalid poll');
  return {
    poll: { ...poll, options: [...poll.options] },
    deadline: now + poll.days * day,
    locked: false,
    votes: new Map(),
    version: 1,
  };
}
export function vote(
  b: Ballot,
  c: Access,
  version: number,
  choices: number[],
  now: number,
): Ballot {
  if (
    !allows(c, 'vote') ||
    c.actor.kind === 'guest' ||
    version !== b.version ||
    !(now < b.deadline)
  )
    throw Error('Voting unavailable');
  if (
    new Set(choices).size !== choices.length ||
    (!b.poll.multiple && choices.length > 1) ||
    choices.some((i) => !Number.isInteger(i) || i < 0 || i >= b.poll.options.length)
  )
    throw Error('Invalid choice');
  const votes = new Map(b.votes);
  const id = c.actor.kind + ':' + c.actor.id;
  if (choices.length) votes.set(id, [...choices]);
  else votes.delete(id);
  return { ...b, votes, locked: b.locked || choices.length > 0, version: b.version + 1 };
}
export function changeBallot(
  b: Ballot,
  c: Access,
  version: number,
  now: number,
  poll: Poll | null,
) {
  if (!allows(c, 'manage') || version !== b.version || !(now < b.deadline) || (poll && b.locked))
    throw Error('Poll unavailable');
  if (!poll) return { ...b, deadline: now, locked: true, version: b.version + 1 };
  return { ...createBallot(poll, b.deadline - b.poll.days * day), version: b.version + 1 };
}
export function results(b: Ballot, c: Access, now: number) {
  if (!allows(c, 'read')) return null;
  const a = c.actor;
  if (
    now < b.deadline &&
    !allows(c, 'manage') &&
    (a.kind === 'guest' || !b.votes.has(a.kind + ':' + a.id))
  )
    return null;
  const counts = b.poll.options.map(() => 0);
  for (const choices of b.votes.values()) for (const i of choices) counts[i] = (counts[i] ?? 0) + 1;
  return {
    voters: b.votes.size,
    counts,
    percent: counts.map((n) => Math.round((100 * n) / (b.votes.size || 1))),
  };
}
export type Edge = { id: string; parent: string | null; author: string; hidden: boolean };
export type Discussion = { nodes: Edge[]; pins: string[]; version: number };
export function subtree(nodes: Edge[], root: string) {
  const children = new Map<string, string[]>();
  for (const n of nodes)
    if (n.parent) {
      const list = children.get(n.parent) ?? [];
      list.push(n.id);
      children.set(n.parent, list);
    }
  const ids = new Set([root]);
  for (const id of ids) for (const child of children.get(id) ?? []) ids.add(child);
  return ids;
}
export function discussionView(d: Discussion, viewer: string, blocked: ReadonlySet<string>) {
  const hidden = new Set<string>();
  for (const n of d.nodes) if (n.hidden) for (const id of subtree(d.nodes, n.id)) hidden.add(id);
  const visible = d.nodes.filter((n) => !hidden.has(n.id) && !blocked.has(n.author));
  const visibleIds = new Set(visible.map((n) => n.id));
  return {
    count: visible.length,
    visible: visible.map((n) =>
      n.parent && !visibleIds.has(n.parent)
        ? { ...n, parent: null, unavailableParent: true }
        : { ...n, unavailableParent: false },
    ),
    ownHidden: d.nodes.filter((n) => n.author === viewer && hidden.has(n.id)),
  };
}
/** A single versioned transaction must cascade the returned detached IDs through the
 * Feed's link, reaction, translation and notice tables, never delete source objects. */
export function moderate(
  d: Discussion,
  c: Access,
  version: number,
  id: string,
  op: 'delete' | 'hide' | 'unhide' | 'pin' | 'unpin',
  confirmedCount?: number,
  replace?: string,
) {
  const node = d.nodes.find((n) => n.id === id);
  const owner = allows(c, 'manage');
  const actor = c.actor;
  if (
    !node ||
    d.version !== version ||
    !allows(c, 'read') ||
    actor.kind === 'guest' ||
    (!owner &&
      !(
        op === 'delete' &&
        actor.granted.has('manage') &&
        node.author === actor.kind + ':' + actor.id
      ))
  )
    throw Error('Unavailable or outdated');
  const ids = subtree(d.nodes, id);
  let pins = d.pins.filter((pin) => pin !== id);
  let nodes = d.nodes;
  if (op === 'pin') {
    if (node.parent || node.hidden) throw Error('Only visible roots can be pinned');
    if (pins.length >= 3) {
      if (!replace || !pins.includes(replace)) throw Error('Select a pin to replace');
      pins = pins.map((p) => (p === replace ? id : p));
    } else pins.push(id);
  } else if (op === 'delete') {
    if (confirmedCount !== ids.size) throw Error('Confirm the current subtree');
    nodes = nodes.filter((n) => !ids.has(n.id));
    pins = pins.filter((pin) => !ids.has(pin));
  } else if (op === 'hide' || op === 'unhide') {
    nodes = nodes.map((n) => (n.id === id ? { ...n, hidden: op === 'hide' } : n));
  } else if (op !== 'unpin') throw Error('Invalid action');
  return { nodes, pins, version: version + 1, detached: op === 'delete' ? [...ids] : [] };
}
type Lifecycle = {
  state: Access['state'];
  deletedAt: number | null;
  pinned: boolean;
  version: number;
};
export function transition(
  post: Lifecycle,
  op: 'archive' | 'delete' | 'restore' | 'purge',
  now: number,
  version: number,
  authorizedOwner: boolean,
) {
  if (
    !authorizedOwner ||
    post.version !== version ||
    post.state === 'removed' ||
    !Number.isFinite(now)
  )
    throw Error('Unavailable');
  const next = { ...post, pinned: false, version: version + 1 };
  if (op === 'purge' && post.state === 'deleted') return null;
  if (
    op === 'restore' &&
    (post.state === 'archived' ||
      (post.state === 'deleted' && post.deletedAt !== null && now < post.deletedAt + 30 * day))
  )
    return { ...next, state: 'active' as const, deletedAt: null };
  if (op === 'archive' && post.state === 'active') return { ...next, state: 'archived' as const };
  if (op === 'delete' && post.state !== 'deleted')
    return { ...next, state: 'deleted' as const, deletedAt: now };
  throw Error('Invalid transition');
}
export function linkedState(
  original: 'visible' | 'denied' | 'purged',
  kind: 'save' | 'simple' | 'thoughts',
  removed: boolean,
) {
  if (removed) return 'removed';
  if (original === 'visible') return 'visible';
  if (kind === 'thoughts') return 'unavailable';
  return original === 'purged' ? 'removed' : 'hidden';
}
