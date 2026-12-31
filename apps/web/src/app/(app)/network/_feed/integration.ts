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
