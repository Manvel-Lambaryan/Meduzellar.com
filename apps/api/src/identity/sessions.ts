import type { Redis } from 'ioredis';
import type { AccountState, SessionKind } from '../generated/prisma/client.js';
import { b64, newToken, sha256, uuidv7 } from './crypto.js';
import type { IdentityStore, Tx } from './store.js';

const hour = 60 * 60 * 1000;
const day = 24 * hour;

/** Reviewed session design (G-3): idle and absolute lifetimes per kind. */
export const lifetimes: Record<SessionKind, { idle: number; absolute: number }> = {
  FULL: { idle: 30 * day, absolute: 90 * day },
  RESTRICTED: { idle: hour, absolute: day },
};

export type ActiveSession = {
  decoy: false;
  id: string;
  accountId: string;
  kind: SessionKind;
  authenticatedAt: Date;
  createdAt: Date;
};
/** `key` is the Redis key of the decoy state (internal; never sent to the browser). */
export type DecoySession = { decoy: true; id: string; accountId: string; key: string };
export type ResolvedSession = ActiveSession | DecoySession;

/** Account states whose sessions stop working at once (sign-in refuses them too). */
export const blockedStates: ReadonlySet<AccountState> = new Set(['LOCKED', 'SUSPENDED']);

const decoyLifetimeSeconds = 24 * 60 * 60;
/** Same as the default `max_attempts` of a real verification challenge. */
const decoyMaxAttempts = 5;
type DecoyState = { id: string; accountId: string; attempts: number };
const decoyKey = (tokenHash: Uint8Array) => `mz:decoy:${b64(tokenHash)}`;

export type IssuedSession = {
  token: string;
  id: string;
  /** Current idle expiry (sliding on the server). */
  expiresAt: Date;
  /** When the cookie itself should expire: the absolute lifetime. */
  cookieExpiresAt: Date;
  /** Server-side only, never sent: whose session it is and its kind (absent for decoys). */
  accountId?: string;
  kind?: SessionKind;
};

export class Sessions {
  constructor(
    private readonly store: IdentityStore,
    private readonly redis: Pick<Redis, 'get' | 'set' | 'del'> | undefined,
  ) {}

  /** Creates a session inside the caller's transaction; returns the only copy of the token. */
  async issue(
    tx: Tx,
    accountId: string,
    kind: SessionKind,
    deviceLabel?: string,
  ): Promise<IssuedSession> {
    const token = newToken();
    const now = new Date();
    const life = lifetimes[kind];
    const session = await tx.session.create({
      data: {
        id: uuidv7(),
        tokenHash: sha256(token),
        accountId,
        kind,
        createdAt: now,
        lastUsedAt: now,
        authenticatedAt: now,
        idleExpiresAt: new Date(now.getTime() + life.idle),
        absoluteExpiresAt: new Date(now.getTime() + life.absolute),
        deviceLabel: deviceLabel?.slice(0, 64) ?? null,
      },
    });
    return {
      token,
      id: session.id,
      expiresAt: session.idleExpiresAt,
      cookieExpiresAt: session.absoluteExpiresAt,
      accountId,
      kind,
    };
  }

  /**
   * A session for a registration that collided with an existing email: behaves like a fresh
   * pending account to the browser, grants nothing and never touches the database.
   */
  async issueDecoy(): Promise<IssuedSession & { accountId: string }> {
    if (!this.redis) throw new Error('Decoy sessions need Redis');
    const token = newToken();
    const id = uuidv7();
    // The same accountId is returned by registration and by GET /account, as for a real account.
    const accountId = uuidv7();
    await this.writeDecoy(decoyKey(sha256(token)), { id, accountId, attempts: 0 });
    return {
      token,
      id,
      accountId,
      expiresAt: new Date(Date.now() + lifetimes.RESTRICTED.idle),
      cookieExpiresAt: new Date(Date.now() + lifetimes.RESTRICTED.absolute),
    };
  }

  private async readDecoy(key: string): Promise<DecoyState | null> {
    const raw = await this.redis?.get(key);
    return raw ? (JSON.parse(raw) as DecoyState) : null;
  }

  private async writeDecoy(key: string, state: DecoyState): Promise<void> {
    await this.redis!.set(key, JSON.stringify(state), 'EX', decoyLifetimeSeconds);
  }

  /** Records a wrong code on a decoy; returns attempts left, like a real challenge. */
  async decoyAttempt(session: DecoySession): Promise<number> {
    const state = await this.readDecoy(session.key);
    if (!state) return 0;
    state.attempts += 1;
    await this.writeDecoy(session.key, state);
    return Math.max(0, decoyMaxAttempts - state.attempts);
  }

  /** A resend gives a real account a fresh code with full attempts; a decoy must match. */
  async resetDecoyAttempts(session: DecoySession): Promise<void> {
    const state = await this.readDecoy(session.key);
    if (state) await this.writeDecoy(session.key, { ...state, attempts: 0 });
  }

  /**
   * Validates a cookie token. Expired, revoked or unknown tokens resolve to null, and so do
   * sessions of a LOCKED or SUSPENDED account: suspension takes effect on every open device.
   */
  async resolve(token: string | undefined): Promise<ResolvedSession | null> {
    if (!token || token.length !== 43) return null;
    const hash = sha256(token);
    const now = new Date();
    const session = await this.store.read((client) =>
      client.session.findUnique({
        where: { tokenHash: hash },
        include: { account: { select: { state: true } } },
      }),
    );
    if (!session) {
      const key = decoyKey(hash);
      const decoy = await this.readDecoy(key);
      if (!decoy) return null;
      return { decoy: true, id: decoy.id, accountId: decoy.accountId, key };
    }
    if (
      session.revokedAt ||
      session.idleExpiresAt <= now ||
      session.absoluteExpiresAt <= now ||
      blockedStates.has(session.account.state)
    )
      return null;
    // Sliding idle expiry, written at most once an hour.
    if (now.getTime() - session.lastUsedAt.getTime() > hour) {
      const idle = new Date(
        Math.min(now.getTime() + lifetimes[session.kind].idle, session.absoluteExpiresAt.getTime()),
      );
      await this.store.read((client) =>
        client.session.updateMany({
          where: { id: session.id, revokedAt: null },
          data: { lastUsedAt: now, idleExpiresAt: idle },
        }),
      );
    }
    return {
      decoy: false,
      id: session.id,
      accountId: session.accountId,
      kind: session.kind,
      authenticatedAt: session.authenticatedAt,
      createdAt: session.createdAt,
    };
  }

  async revoke(tx: Tx, where: { id?: string; accountId: string }, reason: string): Promise<number> {
    const result = await tx.session.updateMany({
      where: { ...where, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: reason },
    });
    return result.count;
  }

  async forgetDecoy(token: string | undefined): Promise<void> {
    if (token) await this.redis?.del(decoyKey(sha256(token)));
  }
}
