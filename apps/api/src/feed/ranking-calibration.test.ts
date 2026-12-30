import { rank, rankSegment, ranking, type Candidate } from './ranking.js';

const now = Date.parse('2026-12-28T12:00:00Z');
const historical = {
  following: 3,
  connection: 2,
  project: 3,
  interest: 2,
  skills: 1,
  preference: 2,
  negative: 2,
  engagement: 0.75,
  fresh: 1.5,
  learned: 1.5,
};
function fixture(id: string, patch: Partial<Candidate> = {}): Candidate {
  return {
    id,
    author: id,
    topic: id,
    type: 'text',
    created: now,
    reactions: 0,
    comments: 0,
    following: false,
    connection: false,
    project: false,
    interest: false,
    skills: false,
    preference: 0,
    negative: 0,
    learned: 0,
    ...patch,
  };
}
const scenes: [Candidate, Candidate][] = [
  [
    fixture('followed connection', { following: true, connection: true }),
    fixture('unknown interest skill', { interest: true, skills: true }),
  ],
  [fixture('new interest', { interest: true }), fixture('established popular', { reactions: 500 })],
  [fixture('viral', { reactions: 100000 }), fixture('relevant', { interest: true })],
  [
    fixture('fresh skill', { skills: true }),
    fixture('old interest skill', {
      interest: true,
      skills: true,
      created: now - ranking.freshHalfLife,
    }),
  ],
  [fixture('explicit', { preference: 1 }), fixture('inferred', { learned: 1 })],
  [
    fixture('less followed', { following: true, preference: -1 }),
    fixture('interest', { interest: true }),
  ],
  [
    fixture('not interested', { interest: true, negative: 1 }),
    fixture('other interest', { interest: true }),
  ],
  [fixture('new account one'), fixture('new account two', { created: now - 1000 })],
  [
    fixture('followed dominant', { following: true, topic: 'one' }),
    fixture('followed different', { following: true, topic: 'other' }),
  ],
  [fixture('project', { project: true, learned: 0.8 }), fixture('skill', { skills: true })],
  [fixture('newer'), fixture('older', { created: now - ranking.freshHalfLife })],
  [fixture('reset popular', { reactions: 100 }), fixture('reset new')],
];
test('compares A and B on identical input with B as the runtime default', () => {
  const results = scenes.map(([x, y], index) => {
    const additional =
      index === 8
        ? Array.from({ length: 6 }, (_, i) =>
            fixture('dominant ' + i, { topic: 'one', following: true, connection: true }),
          )
        : [];
    const base = [x, y, ...additional];
    const a = rank(base, now, { weights: historical });
    const b = rank(base, now);
    const result = (rows: ReturnType<typeof rank>, id: string) => {
      const position = rows.findIndex((r) => r.id === id);
      const { score, bucket, reasons } = rows[position]!;
      return [+score.toFixed(2), position + 1, bucket, reasons];
    };
    if (index === 8) expect(a.slice(0, 4).some((p) => p.topic === 'other')).toBe(true);
    return [
      index + 1,
      [x, y].map((candidate) => [candidate.id, result(a, candidate.id), result(b, candidate.id)]),
    ];
  });
  expect(results).toHaveLength(12);
  expect(rank(scenes[0]!, now, { weights: historical })[0]?.id).toBe('followed connection');
  expect(rank(scenes[0]!, now)[0]?.id).toBe('unknown interest skill');
  expect(ranking.version).toBe(2);
  expect(ranking.weights).toEqual({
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
  });
  process.stderr.write('A/B ' + JSON.stringify(results) + '\n');
});

test.each([1000, 10000])(
  'measures diversity over rolling windows with %i eligible posts',
  (size) => {
    const pool = Array.from({ length: size }, (_, i) => {
      const bucket = i % 10;
      return fixture('entry ' + i, {
        author: 'author ' + (i % 67),
        topic: 'topic ' + (i % 23),
        following: bucket < 7,
        skills: bucket === 7 || bucket === 8,
        created: now - i,
        type: i % 4 === 0 ? 'project' : 'text',
      });
    });
    const all: ReturnType<typeof rank> = [];
    for (let i = 0; i < size; i += 100)
      all.push(...rank(pool.slice(i, i + 100), now, { prior: all.slice(-3), offset: all.length }));
    const metrics = [10, 50, 100, 200, 500, 1000].map((n) => {
      const rows = all.slice(0, n);
      const peak = (key: 'author' | 'topic') => {
        let max = 0,
          run = 0,
          previous: string | undefined;
        for (const row of rows) {
          run = row[key] === previous ? run + 1 : 1;
          max = Math.max(run, max);
          previous = row[key];
        }
        return max;
      };
      const counts = ['core', 'related', 'discovery'].map(
        (kind) => rows.filter((r) => r.bucket === kind).length,
      );
      const duplicate = n - new Set(rows.map((r) => r.id)).size;
      expect(counts).toEqual([n * 0.7, n * 0.2, n * 0.1]);
      expect(duplicate).toBe(0);
      expect(peak('author')).toBeLessThanOrEqual(2);
      expect(peak('topic')).toBeLessThanOrEqual(3);
      return [
        n,
        ...counts,
        duplicate,
        peak('author'),
        peak('topic'),
        new Set(rows.map((r) => r.author)).size,
        new Set(rows.map((r) => r.topic)).size,
        size - n,
      ];
    });
    process.stderr.write('Diversity ' + size + ' ' + JSON.stringify(metrics) + '\n');
  },
);

const numbered = (groups: [number, number, number], reverse = false) =>
  (reverse ? [2, 1, 0] : [0, 1, 2]).flatMap((kind) => Array(groups[kind]).fill(kind) as number[]);
const scenarios: [string, number[], 'author' | 'topic' | undefined][] = [
  [
    'A shuffled',
    numbered([700, 200, 100]).map((_, i, base) => base[(i * 7919) % base.length]!),
    undefined,
  ],
  ['B clustered', numbered([700, 200, 100]), undefined],
  ['C reverse clustered', numbered([700, 200, 100], true), undefined],
  ['D dominant core', numbered([950, 30, 20]), undefined],
  ['E dominant discovery', numbered([100, 100, 800], true), undefined],
  ['F small network', numbered([12, 7, 5]), undefined],
  ['G dominant author', numbered([700, 200, 100]), 'author'],
  ['H dominant topic', numbered([700, 200, 100]), 'topic'],
  ['I cold start', numbered([0, 0, 1000]), undefined],
];
test.each(scenarios)('rolling candidate window distribution %s', (name, kinds, dominant) => {
  const input = kinds.map((kind, i) =>
    fixture('id' + i, {
      following: kind === 0,
      skills: kind === 1,
      author: dominant === 'author' && i < 850 ? 'dominant' : 'author' + (i % 53),
      topic: dominant === 'topic' && i < 850 ? 'dominant' : 'topic' + (i % 29),
      created: now - i,
    }),
  );
  const start = performance.now(),
    before = process.memoryUsage().heapUsed;
  const result = rankSegment(input, now);
  const duplicate = result.length - new Set(result.map((p) => p.id)).size;
  const missing = input.length - new Set(result.map((p) => p.id)).size;
  expect(duplicate).toBe(0);
  expect(missing).toBe(0);
  const samples = [
    ...new Set([10, 50, 100, 200, 500, input.length].filter((n) => n <= input.length)),
  ].map((n) => {
    const group = result.slice(0, n);
    return [
      n,
      ...['core', 'related', 'discovery'].map(
        (bucket) => group.filter((p) => p.bucket === bucket).length,
      ),
    ];
  });
  function peak(key: 'author' | 'topic') {
    let largest = 0,
      run = 0,
      prior = '';
    for (const row of result) {
      run = row[key] === prior ? run + 1 : 1;
      prior = row[key];
      largest = Math.max(largest, run);
    }
    return largest;
  }
  if (/^[ABC]/.test(name)) expect(samples.find(([n]) => n === 100)).toEqual([100, 70, 20, 10]);
  if (!dominant) {
    expect(peak('author')).toBeLessThanOrEqual(2);
    expect(peak('topic')).toBeLessThanOrEqual(3);
  }
  process.stderr.write(
    JSON.stringify({
      dataset: name,
      samples,
      duplicate,
      missing,
      authorRun: peak('author'),
      topicRun: peak('topic'),
      candidates: input.length,
      rankingMs: Math.round(performance.now() - start),
      heapDelta: process.memoryUsage().heapUsed - before,
    }) + '\n',
  );
});

function measureDiversity(
  rows: Pick<Candidate, 'author' | 'topic'>[],
  key: 'author' | 'topic',
  dominant: string,
  limit: number,
) {
  let previous = '',
    run = 0,
    max = 0,
    violations = 0;
  for (const row of rows) {
    run = row[key] && row[key] === previous ? run + 1 : 1;
    previous = row[key];
    max = Math.max(max, run);
    if (run > limit) violations++;
  }
  return { max, violations, firstAlternative: rows.findIndex((row) => row[key] !== dominant) + 1 };
}

test.each([
  ['K', 'author', 600, 2],
  ['L', 'topic', 700, 3],
  ['M', 'author', 500, 2],
  ['N', 'topic', 500, 3],
  ['O', 'author', 660, 2],
  ['P', 'topic', 750, 3],
  ['Q', 'author', 850, 2],
  ['R', 'topic', 850, 3],
] as const)(
  'independent reproduction %s with clustered alternatives',
  (name, key, count, limit) => {
    const rows = Array.from({ length: 1000 }, (_, i) =>
      fixture('d' + i, {
        following: true,
        created: now - i,
        ...(i < count ? { [key]: 'dominant' } : {}),
      }),
    );
    const started = performance.now();
    const result = rankSegment(rows, now);
    const stats = measureDiversity(result, key, 'dominant', limit);
    const unique = new Set(result.map((row) => row.id)).size;
    const unavoidable = Math.max(0, count - limit * (1000 - count + 1));
    process.stderr.write(
      JSON.stringify({
        name,
        returned: result.length,
        unique,
        missing: 1000 - unique,
        ...stats,
        unavoidable,
        elapsed: +(performance.now() - started).toFixed(2),
      }) + '\n',
    );
    expect(result).toHaveLength(rows.length);
    expect(unique).toBe(rows.length);
    expect(stats.violations).toBe(unavoidable);
    if (!unavoidable) expect(stats.max).toBeLessThanOrEqual(limit);
  },
);

test('benchmark Phase 07.3 rank-only on identical synthetic segments', () => {
  const rows = Array.from({ length: 1000 }, (_, i) =>
    fixture('bench' + i, {
      author: i < 600 ? 'a' : 'a' + i,
      topic: i < 700 ? 't' : 't' + i,
      following: i < 700,
      skills: i >= 700 && i < 900,
      created: now - i,
    }),
  );
  const runs = [];
  for (let i = 0; i < 23; i++) {
    const started = performance.now();
    expect(rankSegment(rows, now)).toHaveLength(1000);
    if (i >= 3) runs.push(performance.now() - started);
  }
  runs.sort((a, b) => a - b);
  process.stderr.write(
    'Rank-only benchmark ' +
      JSON.stringify({
        min: runs[0],
        median: (runs[9]! + runs[10]!) / 2,
        p95: runs[18],
        max: runs[19],
        rss: process.memoryUsage().rss,
      }) +
      '\n',
  );
});

test.each(['S', 'T'] as const)(
  'independent feasible dimension %s survives an impossible dimension',
  (name) => {
    const rows = Array.from({ length: 120 }, (_, i) =>
      fixture('same' + i, {
        following: true,
        created: now - i,
        author: name === 'S' ? 'all' : 'a' + (i % 3),
        topic: name === 'T' ? 'all' : 't' + (i % 4),
      }),
    );
    const started = performance.now(),
      ranked = rankSegment(rows, now);
    expect(new Set(ranked.map((p) => p.id)).size).toBe(120);
    const author = measureDiversity(ranked, 'author', 'all', 2),
      topic = measureDiversity(ranked, 'topic', 'all', 3);
    expect(name === 'S' ? topic.violations : author.violations).toBe(0);
    expect(name === 'S' ? author.violations : topic.violations).toBe(name === 'S' ? 118 : 117);
    process.stderr.write(
      JSON.stringify({
        name,
        returned: ranked.length,
        author,
        topic,
        ms: performance.now() - started,
      }) + '\n',
    );
  },
);

test.each([
  ['U feasible', ['a:x', 'a:x', 'a:x', 'b:y', 'b:y', 'c:z']],
  ['U joint tail', ['b:y', 'b:y', 'a:y', 'a:y', 'a:y', 'a:x']],
  ['U constrained', ['a:y', 'a:y', 'a:y', 'a:y', 'a:y', 'b:x', 'b:y']],
] as const)('%s against an exhaustive minimum-violations reference', (name, inventory) => {
  const rows = inventory.map((value, i) =>
    fixture('u' + i, {
      author: value.split(':')[0]!,
      topic: value.split(':')[1]!,
      created: now - i,
      following: true,
    }),
  );
  function minViolations(
    remaining: Candidate[],
    author = '',
    topic = '',
    aRun = 0,
    tRun = 0,
  ): number {
    if (!remaining.length) return 0;
    return Math.min(
      ...remaining.map((p, i) => {
        const a = p.author === author ? aRun + 1 : 1,
          t = p.topic === topic ? tRun + 1 : 1;
        return (
          Number(a > 2) +
          Number(t > 3) +
          minViolations(
            remaining.filter((_, j) => i !== j),
            p.author,
            p.topic,
            a,
            t,
          )
        );
      }),
    );
  }
  const minimum = minViolations(rows);
  const started = performance.now(),
    ranked = rankSegment(rows, now);
  const author = measureDiversity(ranked, 'author', 'a', 2),
    topic = measureDiversity(ranked, 'topic', 'x', 3);
  expect(new Set(ranked.map((p) => p.id)).size).toBe(rows.length);
  expect(author.violations + topic.violations).toBe(minimum);
  process.stderr.write(
    JSON.stringify({
      name,
      returned: ranked.length,
      author,
      topic,
      minimum,
      ms: performance.now() - started,
    }) + '\n',
  );
});

test('V: alternatives at positions 501, 750 and 1000 remain available at their first required break', () => {
  const rows = Array.from({ length: 1000 }, (_, i) =>
    fixture('v' + i, {
      author: [500, 749, 999].includes(i) ? 'other' + i : 'main',
      following: true,
      created: now - i,
      topic: '',
    }),
  );
  const started = performance.now(),
    ranked = rankSegment(rows, now);
  expect(new Set(ranked.map((p) => p.id)).size).toBe(1000);
  const author = measureDiversity(ranked, 'author', 'main', 2);
  expect(author.violations).toBe(989);
  const balancedMaximum = Math.ceil(997 / 4);
  expect(author.max).toBe(balancedMaximum);
  expect(author.firstAlternative).toBeLessThanOrEqual(balancedMaximum + 1);
  expect(measureDiversity(ranked, 'topic', '', 3).violations).toBe(0);
  process.stderr.write(
    JSON.stringify({
      name: 'V',
      returned: ranked.length,
      author,
      ms: performance.now() - started,
    }) + '\n',
  );
});

const jointLabels = ['BY', 'BX', 'AX', 'AX', 'AY', 'AX', 'BX', 'BX', 'AY', 'AY', 'BX', 'AY'];
const jointPrior = [
  { author: 'A', topic: 'X' },
  { author: 'A', topic: 'X' },
];

function jointCandidates(labels: string[]) {
  return labels.map((label, i): Candidate => ({
    id: String(i),
    author: label[0]!,
    topic: label[1] ?? '',
    created: 10000 - i * 1000,
    reactions: 0,
    comments: 0,
    following: true,
    connection: false,
    interest: false,
    skills: false,
    project: false,
    preference: 0,
    negative: 0,
    learned: 0,
    type: 'text',
  }));
}

function jointRuns(rows: Pick<Candidate, 'author' | 'topic'>[], prior: typeof jointPrior) {
  const a = measureDiversity([...prior, ...rows], 'author', '', 2);
  const t = measureDiversity([...prior, ...rows], 'topic', '', 3);
  return { author: a.max, topic: t.max, violations: a.violations + t.violations };
}

// Search over counts of identical author/topic pairs rather than post IDs.
function jointFeasible(labels: string[], prior: typeof jointPrior) {
  const pairs = [...new Set(labels)];
  const counts = pairs.map((pair) => labels.filter((label) => label === pair).length);
  const rejected = new Set<string>();
  function find(remaining: number, previous: string, aRun: number, tRun: number): boolean {
    if (!remaining) return true;
    const key = [counts.join(','), previous, aRun, tRun].join('/');
    if (rejected.has(key)) return false;
    for (const [i, pair] of pairs.entries()) {
      if (!counts[i]) continue;
      const a = pair[0] === previous[0] ? aRun + 1 : 1;
      const t = pair[1] && pair[1] === previous[1] ? tRun + 1 : 1;
      if (a > 2 || t > 3) continue;
      counts[i]!--;
      const feasible = find(remaining - 1, pair, a, t);
      counts[i]!++;
      if (feasible) return true;
    }
    rejected.add(key);
    return false;
  }
  const previous = prior.at(-1);
  function trailing(key: 'author' | 'topic') {
    let count = 0;
    for (let i = prior.length - 1; previous?.[key] && prior[i]?.[key] === previous[key]; i--)
      count++;
    return count;
  }
  return find(
    labels.length,
    previous ? previous.author + previous.topic : '',
    trailing('author'),
    trailing('topic'),
  );
}

test.each([
  ['empty prefix', []],
  ['two prior AX posts', jointPrior],
] as const)('Phase 07.4 exact regression with %s', (_name, history) => {
  const prior = [...history];
  const input = jointCandidates(jointLabels);
  expect(jointFeasible(jointLabels, prior)).toBe(true);
  const output = rankSegment(input, 10000, { prior });
  expect(output).toHaveLength(12);
  expect(new Set(output.map((post) => post.id))).toEqual(new Set(input.map((post) => post.id)));
  expect(jointRuns(output, prior)).toEqual({ author: 2, topic: 3, violations: 0 });
  expect(rankSegment(input, 10000, { prior })).toEqual(output);
});

test.each([9, 10, 12, 15, 20])('keeps deterministic joint diversity for %i candidates', (size) => {
  const labels = [...jointLabels, 'BX', 'AY', 'C', 'AY', 'CX', 'BX', 'AX', 'BY'].slice(0, size);
  expect(jointFeasible(labels, jointPrior)).toBe(true);
  const input = jointCandidates(labels);
  const output = rankSegment(input, 10000, { prior: jointPrior });
  expect(jointRuns(output, jointPrior).violations).toBe(0);
  expect(new Set(output.map((post) => post.id))).toEqual(new Set(input.map((post) => post.id)));
  expect(rankSegment(input, 10000, { prior: jointPrior })).toEqual(output);
});

test.each(['mixed topics', 'chronological clusters'] as const)(
  'checks fixed-seed %s against the independent solver',
  (dataset) => {
    let seed = 7431;
    const options =
      dataset === 'mixed topics' ? ['AX', 'AY', 'BX', 'BY', 'A', 'B'] : ['AX', 'AY', 'BX', 'BY'];
    let checked = 0,
      feasible = 0,
      misses = 0;
    for (const size of [9, 10, 12, 15, 20]) {
      for (let sample = 0; sample < 64; sample++) {
        const labels = Array.from({ length: size }, () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return options[(seed >>> 16) % options.length]!;
        });
        if (dataset === 'chronological clusters' && sample % 3 === 0) labels.sort();
        if (dataset === 'chronological clusters' && sample % 3 === 1) labels.sort().reverse();
        const prior = sample % 2 ? jointPrior : [];
        const input = jointCandidates(labels);
        const output = rankSegment(input, 10000, { prior });
        expect(output).toHaveLength(size);
        expect(new Set(output.map((post) => post.id))).toEqual(
          new Set(input.map((post) => post.id)),
        );
        checked++;
        if (jointFeasible(labels, prior)) {
          feasible++;
          if (jointRuns(output, prior).violations) misses++;
        }
      }
    }
    process.stderr.write(
      'Phase 07.4 reference solver ' +
        JSON.stringify({ dataset, checked, feasible, misses }) +
        '\n',
    );
    expect(checked).toBe(320);
    expect(feasible).toBeGreaterThan(250);
    expect(misses).toBe(0);
  },
);

test('preserves all 1000 candidates and the discovery inventory with overlapping author and topic clusters', () => {
  const candidates = Array.from({ length: 1000 }, (_, i) =>
    fixture('mixed-joint-' + i, {
      author: i < 600 ? 'dominant-author' : 'author-' + i,
      topic: i < 700 ? 'dominant-topic' : 'topic-' + i,
      following: i % 10 < 7,
      skills: i % 10 === 7 || i % 10 === 8,
      created: now - i * 1000,
    }),
  );
  const output = rankSegment(candidates, now, { prior: jointPrior });
  expect(output).toHaveLength(1000);
  expect(new Set(output.map(({ id }) => id))).toEqual(new Set(candidates.map(({ id }) => id)));
  expect(jointRuns(output, jointPrior)).toEqual({ author: 2, topic: 3, violations: 0 });
  expect(
    ['core', 'related', 'discovery'].map(
      (bucket) => output.filter((post) => post.bucket === bucket).length,
    ),
  ).toEqual([700, 200, 100]);
  expect(rankSegment(candidates, now, { prior: jointPrior })).toEqual(output);
});
