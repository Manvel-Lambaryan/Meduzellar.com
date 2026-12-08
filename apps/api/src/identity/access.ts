import type { Request } from 'express';
import type { CookieJar } from './identity.controller.js';
import { blockedStates, type Sessions } from './sessions.js';
import type { IdentityStore } from './store.js';

/** Who is calling: an ACTIVE account signed in with a FULL session. */
export type Principal = { accountId: string; sessionId: string };

type SessionEndedListener = (sessionId: string) => void;

/**
 * Identity's in-process contract for other modules (ADR-014: no module reads `identity`
 * tables but Identity). It answers only what a caller needs to authorize a request; it never
 * returns email, phone, names or tokens.
 */
export class IdentityAccess {
  private readonly listeners = new Set<SessionEndedListener>();

  constructor(
    private readonly cookies: CookieJar,
    private readonly sessions: Sessions,
    private readonly store: IdentityStore,
  ) {}

  /**
   * The principal of an HTTP request, or null. Only a FULL session counts: FULL sessions are
   * issued only to ACTIVE accounts, and `Sessions.resolve` refuses revoked or expired sessions
   * and LOCKED or SUSPENDED accounts. Decoy and RESTRICTED sessions are refused.
   */
  async fromRequest(req: Request): Promise<Principal | null> {
    return this.fromToken(this.cookies.read(req, 'session'));
  }

  async fromToken(token: string | undefined): Promise<Principal | null> {
    const session = await this.sessions.resolve(token);
    if (!session || session.decoy || session.kind !== 'FULL') return null;
    return { accountId: session.accountId, sessionId: session.id };
  }

  /** Of the given session ids, those that are still valid FULL sessions of usable accounts. */
  async validSessions(ids: readonly string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const now = new Date();
    const rows = await this.store.read((client) =>
      client.session.findMany({
        where: {
          id: { in: [...ids] },
          kind: 'FULL',
          revokedAt: null,
          idleExpiresAt: { gt: now },
          absoluteExpiresAt: { gt: now },
        },
        select: { id: true, account: { select: { state: true } } },
      }),
    );
    return new Set(rows.filter((row) => row.account.state === 'ACTIVE').map((row) => row.id));
  }

  /** Of the given account ids, those that are ACTIVE (eligible to message and be messaged). */
  async activeAccounts(ids: readonly string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const rows = await this.store.read((client) =>
      client.account.findMany({
        where: { id: { in: [...ids] }, state: 'ACTIVE' },
        select: { id: true, state: true },
      }),
    );
    return new Set(rows.filter((row) => !blockedStates.has(row.state)).map((row) => row.id));
  }

  /** Lets a module react at once when a person signs out (e.g. close their sockets). */
  onSessionEnded(listener: SessionEndedListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Called by Identity after it revoked a session. Listener failures never reach Identity. */
  sessionEnded(sessionId: string): void {
    for (const listener of this.listeners) {
      try {
        listener(sessionId);
      } catch {
        // A listener's problem is its own; the sign-out already succeeded.
      }
    }
  }
}
