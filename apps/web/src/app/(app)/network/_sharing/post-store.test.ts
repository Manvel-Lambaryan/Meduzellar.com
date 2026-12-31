import { createPostStore } from './post-store';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const gone = (id: string) => ({ id, state: 'unavailable' as const });
const ok = (items: ReturnType<typeof gone>[]) =>
  Promise.resolve({ ok: true as const, status: 200, data: { items } });

describe('shared post previews', () => {
  test('many cards ask once, in batches of at most fifty', async () => {
    const asked: string[][] = [];
    const store = createPostStore((ids) => {
      asked.push([...ids]);
      return ok(ids.map(gone));
    });
    const ids = Array.from({ length: 70 }, (_, i) => `p${i}`);
    for (const id of [...ids, ...ids]) store.subscribe(id, () => undefined);
    await flush();
    expect(asked.map((batch) => batch.length)).toEqual([50, 20]);
    expect(store.get('p69')).toEqual(gone('p69'));
  });

  test('a late answer never overwrites a newer one, and a failed check shows nothing', async () => {
    const answers: ((value: Awaited<ReturnType<typeof ok>>) => void)[] = [];
    let fail = false;
    const store = createPostStore(() =>
      fail
        ? Promise.resolve({ ok: false as const, status: 0, error: { code: 'NETWORK' } })
        : new Promise((resolve) => answers.push(resolve)),
    );
    store.subscribe('p', () => undefined);
    await flush();
    store.refresh(true);
    await flush();
    answers[1]!({ ok: true, status: 200, data: { items: [gone('p')] } });
    await flush();
    answers[0]!({
      ok: true,
      status: 200,
      data: { items: [{ id: 'p', state: 'available' } as never] },
    });
    await flush();
    expect(store.get('p')).toEqual(gone('p'));
    fail = true;
    store.refresh();
    await flush();
    expect(store.get('p')).toEqual({ state: 'error' });
  });

  test('nothing is kept after the last card goes', async () => {
    const store = createPostStore((ids) => ok(ids.map(gone)));
    const leave = store.subscribe('p', () => undefined);
    await flush();
    leave();
    expect(store.size()).toBe(0);
    expect(store.get('p')).toEqual({ state: 'loading' });
  });
});
