import { day } from './rules';

// Per-view state only. These functions neither identify a provider nor send content.
export function translateChoice(p: {
  manual: boolean | null;
  never: boolean;
  page: boolean;
  auto: boolean;
  understood: boolean;
  eligible: boolean;
}) {
  if (p.manual !== null) return p.manual;
  return !p.never && p.eligible && (p.page || (p.auto && !p.understood));
}
type Target = {
  viewer: string;
  identity: string;
  accessVersion: string;
  kind: 'post' | 'comment' | 'caption';
  id: string;
  version: number;
  language: string;
};
export function translationSession() {
  const pending = new Map<string, Promise<string>>();
  function cancel() {
    pending.clear();
  }
  async function resolve(
    target: Target,
    authorized: () => boolean,
    request: () => Promise<string>,
  ) {
    if (!authorized()) {
      cancel();
      throw Error('Unavailable');
    }
    const key = JSON.stringify([
      target.viewer,
      target.identity,
      target.accessVersion,
      target.kind,
      target.id,
      target.version,
      target.language,
    ]);
    let task = pending.get(key);
    if (!task) {
      task = Promise.resolve().then(() => {
        if (!authorized() || pending.get(key) !== task) throw Error('Unavailable');
        return request();
      });
      pending.set(key, task);
    }
    try {
      const result = await task;
      if (pending.get(key) !== task || !authorized() || !result.trim()) throw Error('Unavailable');
      return result;
    } catch (error) {
      if (pending.get(key) === task) pending.delete(key);
      throw error;
    }
  }
  return { resolve, cancel };
}

// A projection over an already authorized, single-recipient snapshot. Persisted
// read receipts, removals and group opening belong to the shared notification service.
const priority = {
  reaction: 0,
  comment: 1,
  reply: 2,
  mention: 3,
  repost: 0,
  pin: 0,
  poll: 0,
  draft: 0,
};
type Notice = {
  action: string;
  object: string;
  actor: string;
  kind: keyof typeof priority;
  at: number;
  read: boolean;
};
export function groupsFor(recipient: string, events: Notice[], now: number) {
  const unique = new Map<string, Notice>();
  for (const event of events) {
    if (event.actor === recipient || !(event.at > now - 90 * day && event.at <= now)) continue;
    const old = unique.get(event.action);
    if (!old || priority[event.kind] > priority[old.kind]) unique.set(event.action, event);
  }
  const groups: Notice[][] = [];
  const windows = new Map<string, Notice[]>();
  for (const event of [...unique.values()].sort((a, b) => a.at - b.at)) {
    if (event.kind !== 'reaction' && event.kind !== 'comment') {
      groups.push([event]);
      continue;
    }
    const key = event.kind + ':' + event.object;
    const previous = windows.get(key);
    if (event.read) {
      windows.delete(key);
      groups.push([event]);
      continue;
    }
    const span = event.kind === 'reaction' ? day : 600000;
    if (previous?.[0] && event.at - previous[0].at < span) {
      if (event.kind !== 'reaction' || !previous.some((x) => x.actor === event.actor))
        previous.push(event);
    } else {
      const group = [event];
      windows.set(key, group);
      groups.push(group);
    }
  }
  const units = groups.flatMap((group) =>
    group[0]?.kind === 'comment' && group.length < 5 ? group.map((e) => [e]) : [group],
  );
  const unread = units.filter((g) => !g[0]?.read).length;
  return {
    badge: unread > 99 ? '99+' : String(unread),
    units: units.map((g) => ({
      actions: g.map((x) => x.action),
      actors: Array.from(new Set(g.map((x) => x.actor))).slice(0, 2),
      total: g.length,
    })),
  };
}
