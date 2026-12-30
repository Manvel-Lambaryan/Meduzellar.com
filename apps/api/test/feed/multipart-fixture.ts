import { hash, type PrivateStore } from '../../src/feed/media-processing.js';
import { partLength, type MultipartStore, type Part, type Plan } from '../../src/feed/multipart.js';

/** Isolated provider double. The tests drive transfer with putPart, without HTTP or external storage. */
export function multipartFixture(
  store: PrivateStore,
): MultipartStore & { putPart: (asset: string, number: number, bytes: Buffer) => void } {
  type Session = {
    plan: Plan;
    parts: Map<number, { part: Part; bytes: Buffer }>;
    tickets: Map<number, Part>;
    state: 'open' | 'complete' | 'aborted';
  };
  const sessions = new Map<string, Session>();
  const get = (asset: string) => {
    const session = sessions.get(asset);
    if (!session || session.state === 'aborted') throw Error('Unavailable');
    return session;
  };
  return {
    capabilities: {
      minPartBytes: 5 * 1024 * 1024,
      maxPartBytes: 16 * 1024 * 1024,
      maxParts: 10000,
      shortFinal: true,
    },
    async open(asset, plan) {
      if (!sessions.has(asset))
        sessions.set(asset, { plan, parts: new Map(), tickets: new Map(), state: 'open' });
      if (JSON.stringify(get(asset).plan) !== JSON.stringify(plan)) throw Error('Plan conflict');
    },
    async authorize(asset, part) {
      const session = get(asset);
      if (session.state !== 'open' || partLength(session.plan, part.number) !== part.bytes)
        throw Error('Invalid part');
      const prior = session.tickets.get(part.number);
      if (prior && prior.sha256 !== part.sha256) throw Error('Conflicting part');
      session.tickets.set(part.number, part);
      return {
        method: 'PUT',
        url: 'https://isolated.invalid/' + asset + '/' + part.number,
        headers: {},
        expiresAt: new Date(Date.now() + 30000).toISOString(),
      };
    },
    putPart(asset, number, bytes) {
      const session = get(asset);
      const ticket = session.tickets.get(number);
      if (
        session.state !== 'open' ||
        !ticket ||
        bytes.length !== ticket.bytes ||
        hash(bytes) !== ticket.sha256
      )
        throw Error('Invalid bytes');
      session.parts.set(number, { part: ticket, bytes });
    },
    async confirmed(asset) {
      return [...get(asset).parts.values()].map((x) => x.part);
    },
    async complete(asset, parts) {
      const session = get(asset);
      if (session.state === 'complete') return;
      async function* assemble() {
        for (const p of parts) {
          const stored = session.parts.get(p.number);
          if (!stored || stored.part.sha256 !== p.sha256) throw Error('Incomplete');
          yield stored.bytes;
        }
      }
      await store.put(asset + '/source', assemble());
      session.state = 'complete';
    },
    async abort(asset) {
      const session = sessions.get(asset);
      if (session?.state === 'complete') return;
      if (session) {
        session.state = 'aborted';
        session.parts.clear();
        session.tickets.clear();
      }
    },
  };
}
