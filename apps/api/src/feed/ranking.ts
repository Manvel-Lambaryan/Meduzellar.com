const day = 86400000;
export const ranking = {
  version: 2,
  retrievalBatches: 2,
  candidates: 500,
  window: 100,
  ttl: 30 * 60_000,
  fresh: 60_000,
  distribution: [
    'core',
    'core',
    'related',
    'core',
    'core',
    'discovery',
    'core',
    'related',
    'core',
    'core',
  ],
  authorRun: 2,
  topicRun: 3,
  freshHalfLife: 7 * day,
  learnedHalfLife: 14 * day,
  signalRetention: 30 * day,
  learnedTypeShare: 0.25,
  engagementReference: 100,
  commentEngagementMultiplier: 1.5,
  weights: {
    following: 2.5,
    connection: 1.5,
    project: 3,
    interest: 3,
    skills: 2,
    preference: 3,
    negative: 3,
    engagement: 0.75,
    fresh: 1.5,
    learned: 2,
  },
  strengths: { view: 0.1, read: 0.4, reaction: 0.5, comment: 0.6, save: 1, repost: 1, follow: 1 },
} as const;
export type Reason =
  | 'Following'
  | 'Connection'
  | 'Interest'
  | 'Similar content'
  | 'Skills'
  | 'Followed project'
  | 'Discovery';
type Bucket = (typeof ranking.distribution)[number];
export type Candidate = {
  id: string;
  author: string;
  topic: string;
  type: string;
  created: number;
  reactions: number;
  comments: number;
  following: boolean;
  connection: boolean;
  project: boolean;
  interest: boolean;
  skills: boolean;
  preference: number;
  negative: number;
  learned: number;
};
export const fold = (value: string) =>
  value.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ');
export const topics = (text: string) =>
  Array.from(
    new Set(
      (text.normalize('NFKC').match(/#[\p{L}\p{M}\p{N}_]+/gu) ?? [])
        .slice(0, 5)
        .map((x) => fold(x.slice(1))),
    ),
  );
const clamp = (n: number, min: number, max: number) =>
  Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 0;
export function decayed(strength: number, age: number) {
  return age < 0 || age > ranking.signalRetention
    ? 0
    : clamp(strength, 0, 1) * 2 ** (-age / ranking.learnedHalfLife);
}
export function fresh(created: number, now: number) {
  return 2 ** (-Math.max(0, now - created) / ranking.freshHalfLife);
}
export type Weights = { [K in keyof typeof ranking.weights]: number };
type RankOptions = {
  weights?: Weights;
  take?: number;
  prior?: { author: string; topic: string }[];
  offset?: number;
};
function category(p: Candidate): Bucket {
  return p.following || p.connection || p.project || p.interest || p.preference > 0
    ? 'core'
    : p.skills || p.learned > 0
      ? 'related'
      : 'discovery';
}
export function rankSegment(candidates: Candidate[], now: number, options: RankOptions = {}) {
  return rank(candidates, now, { ...options, take: candidates.length });
}

type Dimension = 'author' | 'topic';
class Diversity {
  private readonly counts = new Map<string, number>();
  private readonly groups = new Map<number, Set<string>>();
  readonly costs = [0, 0, 0];
  readonly spacing = [0, 0, 0];
  repeat = 0;
  private previous: string;
  private run: number;
  private largest = '';
  private largestCount = 0;
  private secondCount = 0;
  private readonly balancedLimit: number;

  constructor(
    rows: Ranked[],
    key: Dimension,
    private readonly limit: number,
    prior: NonNullable<RankOptions['prior']>,
  ) {
    for (const row of rows) {
      const value = row[key];
      if (value) this.counts.set(value, (this.counts.get(value) ?? 0) + 1);
    }
    this.previous = prior.at(-1)?.[key] ?? '';
    this.run = 0;
    if (this.previous) {
      for (let i = prior.length - 1; i >= 0 && prior[i]?.[key] === this.previous; i--) this.run++;
    }
    for (const [value, count] of this.counts) {
      this.group(count).add(value);
      this.largestCount = Math.max(this.largestCount, count);
    }
    this.refreshLeaders();
    // Even an intrinsically dominant inventory can distribute its separators.
    const peak = Math.ceil(
      (this.largestCount + (this.largest === this.previous ? this.run : 0)) /
        (rows.length - this.largestCount + 1),
    );
    this.balancedLimit = Math.max(limit, peak);
  }

  private group(count: number) {
    let group = this.groups.get(count);
    if (!group) this.groups.set(count, (group = new Set()));
    return group;
  }

  private refreshLeaders() {
    while (this.largestCount && !this.groups.get(this.largestCount)?.size) this.largestCount--;
    const largest = this.groups.get(this.largestCount);
    this.largest = largest?.values().next().value ?? '';
    this.secondCount = this.largestCount;
    if (largest?.size === 1) {
      do {
        this.secondCount--;
      } while (this.secondCount > 0 && !this.groups.get(this.secondCount)?.size);
    }
  }

  prepare(remaining: number) {
    this.refreshLeaders();
    this.repeat = Number(this.run >= this.limit);
    for (const [i, limit] of [this.limit, this.balancedLimit].entries()) {
      const values = i ? this.spacing : this.costs;
      // All groups except the leader and the existing tail are equivalent:
      // after picking one, its count is strictly below the unchanged leader.
      values[0] = this.bound(0, this.largestCount, 0, remaining - 1, limit);
      values[1] = this.cost(this.previous, this.run + 1, remaining - 1, limit);
      values[2] = this.cost(this.largest, 1, remaining - 1, limit);
    }
  }

  get neutral() {
    return (
      !this.repeat &&
      this.costs[0] === this.costs[1] &&
      this.costs[0] === this.costs[2] &&
      this.spacing[0] === this.spacing[1] &&
      this.spacing[0] === this.spacing[2]
    );
  }

  classify(value: string) {
    if (!value) return 0;
    return value === this.previous ? 1 : value === this.largest ? 2 : 0;
  }

  private bound(chosen: number, others: number, run: number, remaining: number, limit: number) {
    // Each other item can create one more separator; only the leading run
    // has already used any of its capacity.
    return Math.max(
      0,
      chosen - limit * (remaining - chosen + 1) + Math.min(run, limit),
      others - limit * (remaining - others + 1),
    );
  }

  floor(remaining: number, balanced = false) {
    const count = this.counts.get(this.previous) ?? 0;
    return this.bound(
      count,
      this.previous === this.largest ? this.secondCount : this.largestCount,
      this.run,
      remaining,
      balanced ? this.balancedLimit : this.limit,
    );
  }

  private cost(value: string, run: number, remainingAfter: number, limit: number) {
    const count = Math.max(0, (this.counts.get(value) ?? 0) - 1);
    const others = value === this.largest ? this.secondCount : this.largestCount;
    return Number(run > limit) + this.bound(count, others, run, remainingAfter, limit);
  }

  take(value: string) {
    this.run = value && value === this.previous ? this.run + 1 : Number(!!value);
    this.previous = value;
    if (!value) return;
    const count = this.counts.get(value)! - 1;
    this.groups.get(count + 1)?.delete(value);
    if (count) {
      this.counts.set(value, count);
      this.group(count).add(value);
    } else this.counts.delete(value);
  }
}
function repairSuffix(rows: Ranked[], prior: NonNullable<RankOptions['prior']>) {
  const suffixLength = Math.min(rows.length, 8);
  if (suffixLength < 2) return rows;
  const start = rows.length - suffixLength;
  const prefix = [...prior, ...rows.slice(Math.max(0, start - ranking.topicRun), start)].slice(
    -ranking.topicRun,
  );
  const tail = rows.slice(start);
  const previous = prefix.at(-1);
  function trailing(key: Dimension) {
    let count = 0;
    for (let i = prefix.length - 1; i >= 0 && prefix[i]![key] === previous?.[key]; i--) count++;
    return count;
  }
  function nextRuns(a: string, t: string, ar: number, tr: number, row: Ranked) {
    return [row.author === a ? ar + 1 : 1, row.topic && row.topic === t ? tr + 1 : 1] as const;
  }
  function violations(a: number, t: number) {
    return Number(a > ranking.authorRun) + Number(t > ranking.topicRun);
  }
  const initialAuthorRun = trailing('author'),
    initialTopicRun = trailing('topic');
  let a = previous?.author ?? '',
    t = previous?.topic ?? '',
    ar = initialAuthorRun,
    tr = initialTopicRun,
    observed = 0;
  for (const row of tail) {
    [ar, tr] = nextRuns(a, t, ar, tr, row);
    observed += violations(ar, tr);
    a = row.author;
    t = row.topic;
  }
  if (!observed) return rows;
  const lowerBound =
    new Diversity(tail, 'author', ranking.authorRun, prefix).floor(tail.length) +
    new Diversity(tail, 'topic', ranking.topicRun, prefix).floor(tail.length);
  if (observed === lowerBound) return rows;
  const failed = new Set<string>();
  function arrange(
    mask: number,
    last: number,
    ar: number,
    tr: number,
    budget: number,
  ): Ranked[] | undefined {
    if (!mask) return [];
    const key = [mask, last, ar, tr, budget].join(':');
    if (failed.has(key)) return undefined;
    const preceding = tail[last] ?? previous;
    // Try the original order first for equal joint-constraint outcomes.
    for (let index = 0; index < tail.length; index++) {
      if (!(mask & (1 << index))) continue;
      const row = tail[index]!;
      const [an, tn] = nextRuns(preceding?.author ?? '', preceding?.topic ?? '', ar, tr, row);
      const charge = violations(an, tn);
      if (charge > budget) continue;
      const rest = arrange(mask ^ (1 << index), index, an, tn, budget - charge);
      if (rest) return [row, ...rest];
    }
    failed.add(key);
    return undefined;
  }
  for (let budget = lowerBound; budget < observed; budget++) {
    const improved = arrange((1 << tail.length) - 1, -1, initialAuthorRun, initialTopicRun, budget);
    if (improved) return [...rows.slice(0, start), ...improved];
  }
  return rows;
}

/**
 * Repair violations that need an earlier change than the exact suffix can
 * reach. Only a bounded neighborhood of each violation can propose a swap.
 */
function repairJoint(
  rows: Ranked[],
  prior: NonNullable<RankOptions['prior']>,
  authorFloor: number,
  topicFloor: number,
) {
  const radius = 12;
  const passes = 4;
  const history = prior.slice(-ranking.topicRun);
  const rowAt = (index: number, source = rows) =>
    index >= 0 ? source[index] : history[history.length + index];
  // Each excess item ends one forbidden window. A swap affects only
  // windows containing either swapped position, even for long runs.
  function charge(index: number, key: Dimension, limit: number, source = rows) {
    const value = rowAt(index, source)?.[key];
    if (!value) return 0;
    for (let depth = 1; depth <= limit; depth++) {
      if (rowAt(index - depth, source)?.[key] !== value) return 0;
    }
    return 1;
  }
  const author = new Uint8Array(rows.length);
  const topic = new Uint8Array(rows.length);
  let authorTotal = 0;
  let topicTotal = 0;
  let lastAuthor = '',
    lastTopic = '',
    authorRun = 0,
    topicRun = 0;
  for (let index = -history.length; index < rows.length; index++) {
    const row = rowAt(index)!;
    authorRun = row.author && row.author === lastAuthor ? authorRun + 1 : Number(!!row.author);
    topicRun = row.topic && row.topic === lastTopic ? topicRun + 1 : Number(!!row.topic);
    lastAuthor = row.author;
    lastTopic = row.topic;
    if (index < 0) continue;
    authorTotal += author[index] = Number(authorRun > ranking.authorRun);
    topicTotal += topic[index] = Number(topicRun > ranking.topicRun);
  }
  if (authorTotal === authorFloor && topicTotal === topicFloor) return rows;

  function swap(a: number, b: number) {
    const first = rows[a]!;
    rows[a] = rows[b]!;
    rows[b] = first;
  }

  let attempts = 0;
  for (let pass = 0; pass < passes; pass++) {
    let changed = false;
    for (let end = 0; end < rows.length; end++) {
      if (!(authorTotal > authorFloor && author[end]) && !(topicTotal > topicFloor && topic[end]))
        continue;
      let best:
        | { left: number; right: number; gain: number; bucketChange: number; a: number; t: number }
        | undefined;
      const participants = Math.max(0, end - ranking.topicRun);
      for (let at = participants; at <= end; at++) {
        for (
          let neighbor = Math.max(0, at - radius);
          neighbor <= Math.min(rows.length - 1, at + radius);
          neighbor++
        ) {
          if (at === neighbor) continue;
          const left = Math.min(at, neighbor),
            right = Math.max(at, neighbor);
          const first = rows[left]!,
            second = rows[right]!;
          if (first.author === second.author && first.topic === second.topic) continue;
          // Leave a dimension already at a positive lower bound untouched.
          // A different arrangement could use the same number of violations
          // while worsening the balanced run-length fallback.
          if (
            (authorFloor && authorTotal === authorFloor && first.author !== second.author) ||
            (topicFloor && topicTotal === topicFloor && first.topic !== second.topic)
          )
            continue;
          if (++attempts > 4096) return rows;
          swap(left, right);
          let a = 0,
            t = 0;
          for (
            let index = left;
            index < rows.length && index <= right + ranking.topicRun;
            index++
          ) {
            if (index > left + ranking.topicRun && index < right) continue;
            a += charge(index, 'author', ranking.authorRun) - author[index]!;
            t += charge(index, 'topic', ranking.topicRun) - topic[index]!;
          }
          swap(left, right);
          if (a > 0 || t > 0 || a + t >= 0) continue;
          const gain = -a - t,
            bucketChange = Number(first.bucket !== second.bucket);
          if (
            !best ||
            gain > best.gain ||
            (gain === best.gain &&
              (bucketChange < best.bucketChange ||
                (bucketChange === best.bucketChange && right - left < best.right - best.left)))
          ) {
            best = { left, right, gain, bucketChange, a, t };
          }
        }
      }
      if (!best) continue;
      swap(best.left, best.right);
      authorTotal += best.a;
      topicTotal += best.t;
      for (
        let index = best.left;
        index < rows.length && index <= best.right + ranking.topicRun;
        index++
      ) {
        if (index > best.left + ranking.topicRun && index < best.right) continue;
        author[index] = charge(index, 'author', ranking.authorRun);
        topic[index] = charge(index, 'topic', ranking.topicRun);
      }
      changed = true;
      if (authorTotal === authorFloor && topicTotal === topicFloor) return rows;
    }
    if (!changed) break;
  }
  // Small inventories can need a coordinated move even when no single
  // swap helps. Try insertions and three-item cycles only for up to 20
  // rows, in increasing span order, with at most two accepted moves.
  if (rows.length > 20) return rows;
  function improveShort() {
    function improves(candidate: Ranked[]) {
      let a = 0,
        t = 0;
      for (let i = 0; i < rows.length; i++) {
        if (
          (authorFloor &&
            authorTotal === authorFloor &&
            candidate[i]!.author !== rows[i]!.author) ||
          (topicFloor && topicTotal === topicFloor && candidate[i]!.topic !== rows[i]!.topic)
        )
          return false;
        a += charge(i, 'author', ranking.authorRun, candidate);
        t += charge(i, 'topic', ranking.topicRun, candidate);
        if (a > authorTotal || t > topicTotal) return false;
      }
      if (a + t >= authorTotal + topicTotal) return false;
      authorTotal = a;
      topicTotal = t;
      rows = candidate;
      return true;
    }
    for (let span = 2; span < rows.length; span++) {
      for (let left = 0; left + span < rows.length; left++) {
        const right = left + span;
        for (const [from, to] of [
          [left, right],
          [right, left],
        ] as const) {
          const candidate = rows.slice();
          candidate.splice(to, 0, candidate.splice(from, 1)[0]!);
          if (improves(candidate)) return true;
        }
        for (let middle = left + 1; middle < right; middle++) {
          const a = rows[left]!,
            b = rows[middle]!,
            c = rows[right]!;
          for (const cycle of [
            [b, c, a],
            [c, a, b],
          ] as const) {
            const candidate = rows.slice();
            [candidate[left], candidate[middle], candidate[right]] = cycle;
            if (improves(candidate)) return true;
          }
        }
      }
    }
    return false;
  }
  for (let step = 0; step < 2 && (authorTotal > authorFloor || topicTotal > topicFloor); step++) {
    if (!improveShort()) break;
  }
  return rows;
}

export function rank(candidates: Candidate[], now: number, options: RankOptions = {}) {
  const unique = new Map(
    candidates.filter((p) => Number.isFinite(p.created) && p.created <= now).map((p) => [p.id, p]),
  );
  const rows: Ranked[] = [];
  const w = options.weights ?? ranking.weights;
  for (const p of unique.values()) {
    const reasons: [Reason, number][] = [
      ['Following', p.following ? w.following : 0],
      ['Connection', p.connection ? w.connection : 0],
      ['Interest', (p.interest ? w.interest : 0) + w.preference * clamp(p.preference, 0, 1)],
      ['Skills', p.skills ? w.skills : 0],
      ['Followed project', p.project ? w.project : 0],
      ['Similar content', w.learned * clamp(p.learned, 0, 1)],
    ];
    const bucket = category(p);
    const score =
      reasons.reduce((sum, [, value]) => sum + value, 0) +
      w.fresh * fresh(p.created, now) +
      w.engagement *
        clamp(
          Math.log1p(
            Math.max(0, p.reactions) +
              ranking.commentEngagementMultiplier * Math.max(0, p.comments),
          ) / Math.log1p(ranking.engagementReference),
          0,
          1,
        ) -
      w.preference * clamp(-p.preference, 0, 1) -
      w.negative * clamp(p.negative, 0, 1);
    rows.push({
      id: p.id,
      author: p.author,
      topic: p.topic,
      bucket,
      score,
      created: p.created,
      reasons:
        bucket === 'discovery'
          ? ['Discovery']
          : reasons
              .filter(([, v]) => v > 0)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 3)
              .map(([reason]) => reason),
    });
  }
  rows.sort((a, b) => b.score - a.score || b.created - a.created || a.id.localeCompare(b.id));
  const author = new Diversity(rows, 'author', ranking.authorRun, options.prior ?? []);
  const topic = new Diversity(rows, 'topic', ranking.topicRun, options.prior ?? []);
  const authorFloor = author.floor(rows.length),
    topicFloor = topic.floor(rows.length);
  const result: Ranked[] = [];
  // Traverse the score order without sorting or rebuilding buckets per window.
  const successor = Int32Array.from({ length: rows.length + 1 }, (_, i) => i);
  function live(index: number) {
    while (successor[index] !== index) {
      successor[index] = successor[successor[index]!]!;
      index = successor[index]!;
    }
    return index;
  }
  // Equal constraints and bucket mean the first score wins for an entire
  // span. Jump over later rows of that span, including already removed rows.
  const authorEnd = new Uint32Array(rows.length);
  const topicEnd = new Uint32Array(rows.length);
  const pairEnd = new Uint32Array(rows.length);
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]!,
      after = rows[i + 1];
    const sameBucket = row.bucket === after?.bucket;
    const sameAuthor = sameBucket && row.author === after.author;
    const sameTopic = sameBucket && row.topic === after.topic;
    authorEnd[i] = sameAuthor ? authorEnd[i + 1]! : i + 1;
    topicEnd[i] = sameTopic ? topicEnd[i + 1]! : i + 1;
    pairEnd[i] = sameAuthor && sameTopic ? pairEnd[i + 1]! : i + 1;
  }
  const bucketCounts = { core: 0, related: 0, discovery: 0 };
  for (const row of rows) bucketCounts[row.bucket]++;
  const take = Math.min(rows.length, options.take ?? ranking.window);
  while (result.length < take) {
    const target =
      ranking.distribution[((options.offset ?? 0) + result.length) % ranking.distribution.length];
    const remaining = rows.length - result.length;
    author.prepare(remaining);
    topic.prepare(remaining);
    const targetAvailable = !!target && bucketCounts[target] > 0;
    const floor = author.floor(remaining) + topic.floor(remaining);
    const balancedFloor = author.floor(remaining, true) + topic.floor(remaining, true);
    let best = live(0);
    let bestPenalty = Infinity,
      bestSpacing = Infinity,
      bestRepeat = Infinity,
      bestBucket = Infinity;
    const spans = topic.neutral ? authorEnd : author.neutral ? topicEnd : pairEnd;
    for (let i = best; i < rows.length; i = live(spans[i]!)) {
      const candidate = rows[i]!;
      const a = author.classify(candidate.author),
        t = topic.classify(candidate.topic);
      const penalty = author.costs[a]! + topic.costs[t]!;
      if (penalty <= bestPenalty) {
        const balanced = author.spacing[a]! + topic.spacing[t]! - balancedFloor;
        const repeat = (a === 1 ? author.repeat : 0) + (t === 1 ? topic.repeat : 0);
        const bucket = Number(targetAvailable && candidate.bucket !== target);
        if (
          penalty < bestPenalty ||
          (penalty === bestPenalty &&
            (balanced < bestSpacing ||
              (balanced === bestSpacing &&
                (repeat < bestRepeat || (repeat === bestRepeat && bucket < bestBucket)))))
        ) {
          best = i;
          bestPenalty = penalty;
          bestSpacing = balanced;
          bestRepeat = repeat;
          bestBucket = bucket;
        }
        if (penalty === floor && balanced === 0 && repeat === 0 && bucket === 0) break;
      }
    }
    const picked = rows[best]!;
    successor[best] = live(best + 1);
    bucketCounts[picked.bucket]--;
    author.take(picked.author);
    topic.take(picked.topic);
    result.push(picked);
  }
  return take === rows.length
    ? repairJoint(
        repairSuffix(result, options.prior ?? []),
        options.prior ?? [],
        authorFloor,
        topicFloor,
      )
    : result;
}
type Ranked = {
  id: string;
  author: string;
  topic: string;
  bucket: Bucket;
  score: number;
  created: number;
  reasons: Reason[];
};
