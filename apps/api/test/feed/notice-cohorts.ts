import { randomUUID } from 'node:crypto';
import {
  groupNotices,
  type SharedFeedCohorts,
  type SnapshotContext,
  type SnapshotEntry,
  type SnapshotMember,
} from '../../src/feed/notifications.js';

const ttl = 120_000;
const pageSize = 100;
const maxTestEntries = 120_000;
type Projection = ReturnType<typeof groupNotices>;

export function noticeCohorts(at: number, clock = Date.now) {
  const reads = new Map<
    string,
    { version: number; resources: number; keys: Set<string>; history: Map<string, string> }
  >();
  const roots = new Map<
    string,
    {
      recipient: string;
      context: SnapshotContext;
      pending: SnapshotEntry[];
      members: Map<string, SnapshotMember>;
      projection?: Projection;
      children: Map<number, string>;
      until: number;
    }
  >();
  const pages = new Map<string, { root: string; offset: number }>();
  type Actor = Parameters<SharedFeedCohorts['snapshot']>[0];
  const account = (actor: Actor) => (actor.kind === 'active' ? actor.accountId : '');
  function state(recipient: string) {
    let current = reads.get(recipient);
    if (!current) {
      current = { version: 0, resources: 0, keys: new Set(), history: new Map() };
      reads.set(recipient, current);
    }
    return current;
  }
  function discard(token: string) {
    const entry = roots.get(token);
    if (!entry) return;
    for (const page of entry.children.values()) pages.delete(page);
    roots.delete(token);
  }
  function sweep() {
    for (const [token, entry] of roots) if (entry.until <= clock()) discard(token);
  }
  function load(actor: Actor, token: string) {
    sweep();
    const root = roots.get(token);
    return root?.recipient === account(actor) ? root : undefined;
  }
  function displayed(actor: Actor, token: string, anchor: string) {
    const page = pages.get(token);
    const root = page && load(actor, page.root);
    const unit = root?.projection?.units
      .slice(page!.offset, page!.offset + pageSize)
      .find((unit) => unit.keys[0] === anchor);
    return root && unit ? { root, unit } : null;
  }
  const shared: SharedFeedCohorts = {
    time: () => at,
    enabled: async () => new Set(['reaction', 'comment', 'poll', 'mention']),
    async snapshot(actor) {
      const current = state(account(actor));
      return {
        revision: String(current.version),
        read: new Set(current.keys),
        history: new Map(current.history),
      };
    },
    async acknowledge(actor, version, keys) {
      if (!account(actor)) return 'stale';
      const current = state(account(actor));
      if (
        String(current.version) !== version.read ||
        String(current.resources) !== version.resources
      )
        return 'stale';
      keys.forEach((key) => current.keys.add(key));
      current.version++;
      return 'acknowledged';
    },
    async version(actor) {
      const current = state(account(actor));
      return { read: String(current.version), resources: String(current.resources) };
    },
    async begin(actor, context) {
      sweep();
      const recipient = account(actor);
      if (!recipient || roots.size >= 12) throw new Error('Snapshot unavailable');
      const token = randomUUID();
      roots.set(token, {
        recipient,
        context,
        pending: [],
        members: new Map(),
        children: new Map(),
        until: clock() + ttl,
      });
      return token;
    },
    async append(actor, token, entries) {
      const root = load(actor, token);
      if (
        !root ||
        root.projection ||
        entries.length > pageSize ||
        root.pending.length + entries.length > maxTestEntries
      )
        throw new Error('Snapshot unavailable');
      root.pending.push(...entries);
    },
    async seal(actor, token) {
      const root = load(actor, token);
      if (!root || root.projection) throw new Error('Snapshot unavailable');
      const current = state(root.recipient);
      root.projection = groupNotices(
        root.recipient,
        root.pending.map((entry) => entry.notice),
        current.keys,
        root.context.at,
        current.history,
      );
      const sources = new Map(root.pending.map((entry) => [entry.key, entry.source]));
      for (const unit of root.projection.units)
        for (const key of unit.keys) root.members.set(key, { key, source: sources.get(key)! });
      root.pending = [];
    },
    async discard(actor, token) {
      if (load(actor, token)) discard(token);
    },
    async page(actor, token, offset) {
      const parent = pages.get(token)?.root ?? token;
      const root = load(actor, parent);
      if (!root?.projection) return null;
      const { badge, unread, units } = root.projection;
      if (offset > units.length || (offset === units.length && units.length)) return null;
      const selected = units.slice(offset, offset + pageSize);
      let child = root.children.get(offset) ?? null;
      if (selected.length && !child) {
        child = randomUUID();
        root.children.set(offset, child);
        pages.set(child, { root: parent, offset });
      }
      return {
        context: root.context,
        badge,
        unread,
        token: child,
        next: offset + selected.length < units.length ? offset + selected.length : null,
        units: selected.map(({ keys, ...unit }) => ({ anchor: keys[0]!, ...unit })),
      };
    },
    async cohort(actor, token, anchor) {
      const entry = displayed(actor, token, anchor);
      if (!entry) return null;
      async function* members() {
        const { unit, root } = entry!;
        for (let start = 0; start < unit.keys.length; start += pageSize)
          yield unit.keys.slice(start, start + pageSize).map((key) => root.members.get(key)!);
      }
      return { context: entry.root.context, members: members() };
    },
    async acknowledgeCohort(actor, token, anchor, revision, batches) {
      const entry = displayed(actor, token, anchor);
      if (!entry) return 'unavailable';
      const members = new Set(entry.unit.keys);
      const eligible = new Set<string>();
      for await (const keys of batches) {
        if (keys.length > pageSize || keys.some((key) => !members.has(key))) return 'unavailable';
        keys.forEach((key) => eligible.add(key));
      }
      if (!eligible.size || !displayed(actor, token, anchor)) return 'unavailable';
      const current = state(entry.root.recipient);
      if (String(current.resources) !== revision.resources) return 'stale';
      if ([...eligible].every((key) => current.keys.has(key))) return 'acknowledged';
      if (
        String(current.version) !== revision.read ||
        entry.root.context.version.read !== revision.read
      )
        return 'stale';
      const cohort = randomUUID();
      eligible.forEach((key) => {
        current.keys.add(key);
        if (entry.unit.keys.length > 1 && !current.history.has(key))
          current.history.set(key, cohort);
      });
      current.version++;
      return 'acknowledged';
    },
  };

  return Object.assign(shared, {
    invalidate(actor: Actor) {
      state(account(actor)).resources++;
    },
    storage() {
      sweep();
      return {
        roots: roots.size,
        tokens: pages.size,
        members: [...roots.values()].reduce((n, r) => n + r.members.size, 0),
        bytes: Buffer.byteLength(
          JSON.stringify({
            roots: [...roots].map(([id, r]) => [id, r.context, [...r.members], r.projection]),
            pages: [...pages],
          }),
        ),
      };
    },
  });
}
