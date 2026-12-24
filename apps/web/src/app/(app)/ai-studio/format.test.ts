import { axis, buckets, exampleArgs, plural, restored, shown } from './format';

describe('AI Studio figures', () => {
  const report = (days: number, from: string, daily: Array<[string, number, number]> = []) => ({
    days,
    from,
    daily: daily.map(([date, requests, failed]) => ({ date, requests, failed })),
  });

  it('shows every day of a short period, quiet days included', () => {
    const days = buckets(report(7, '2026-12-19T00:00:00.000Z', [['2026-12-21', 4, 1]]));
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual({ from: '2026-12-19', to: '2026-12-19', requests: 0, failed: 0 });
    expect(days[2]).toEqual({ from: '2026-12-21', to: '2026-12-21', requests: 4, failed: 1 });
    expect(days.at(-1)?.to).toBe('2026-12-25');
  });

  it('adds long periods into weeks that end on the last day, without losing requests', () => {
    const weeks = buckets(
      report(90, '2026-09-27T00:00:00.000Z', [
        ['2026-09-27', 3, 0],
        ['2026-12-19', 2, 1],
        ['2026-12-25', 5, 0],
      ]),
    );
    expect(weeks).toHaveLength(13);
    expect(weeks[0]).toEqual({ from: '2026-09-27', to: '2026-10-02', requests: 3, failed: 0 });
    expect(weeks.at(-1)).toEqual({ from: '2026-12-19', to: '2026-12-25', requests: 7, failed: 1 });
    expect(weeks.reduce((sum, week) => sum + week.requests, 0)).toBe(10);
  });

  it('gives a round axis of whole numbers that holds the largest value', () => {
    expect(axis(0)).toEqual({ step: 1, max: 1 });
    expect(axis(3)).toEqual({ step: 1, max: 3 });
    expect(axis(18)).toEqual({ step: 5, max: 20 });
    expect(axis(100)).toEqual({ step: 50, max: 100 });
    expect(axis(1234)).toEqual({ step: 500, max: 1500 });
  });

  it('starts a tool test with the required arguments only', () => {
    const schema = {
      properties: { page: { type: 'string', enum: ['home', 'jobs'] }, query: { type: 'string' } },
      required: ['page'],
    };
    expect(JSON.parse(exampleArgs(schema))).toEqual({ page: 'home' });
    expect(JSON.parse(exampleArgs({ properties: {} }))).toEqual({});
  });

  it('counts nouns in words', () => {
    expect(plural(0, 'draft')).toBe('0 drafts');
    expect(plural(1, 'passage')).toBe('1 passage');
    expect(plural(2, 'case')).toBe('2 cases');
  });

  it('says what a release was restored from', () => {
    expect(restored(null)).toBe('');
    expect(restored(0)).toBe('built-in settings restored');
    expect(restored(3)).toBe('restored from release 3');
  });

  it('writes configuration values in words', () => {
    expect(shown(null)).toBe('—');
    expect(shown(false)).toBe('no');
    expect(shown('')).toBe('(empty)');
    expect(shown(0.7)).toBe('0.7');
    expect(shown({ title: 'Tone', text: 'Be kind.', enabled: false })).toBe('Tone (off): Be kind.');
    expect(shown(['en', 'hy'])).toBe('["en","hy"]');
  });
});
