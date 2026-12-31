/**
 * The grouping rule the API's notification projection is checked against (fixed windows, unread
 * grouping, mention precedence, self exclusion). This is its only copy: no web screen groups
 * notices, so the rule lives with the tests of the projection that must satisfy it.
 */
const day = 86_400_000;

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
