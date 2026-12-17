import type { Request } from 'express';
import type { CookieJar } from './identity.controller.js';
import { canonicalEmail } from './rules.js';
import { blockedStates, type Sessions } from './sessions.js';
import type { IdentityStore } from './store.js';

/** Who is calling: an ACTIVE account signed in with a FULL session. */
export type Principal = { accountId: string; sessionId: string };

type SessionEndedListener = (sessionId: string) => void;
type AccountActiveListener = (accountId: string) => void | Promise<void>;

/** The name a person gave Identity, for their public Messenger profile (MA-DEC-027). */
export type PublicName = { givenName: string | null; familyName: string | null };

/**
 * Identity's in-process contract for other modules (ADR-014: no module reads `identity`
 * tables but Identity). It answers only what a caller needs to authorize a request; it never
 * returns email, phone or tokens. Names leave Identity only through `publicNames`, for the
 * public Messenger profile the owner decided every ACTIVE account gets (MA-DEC-027).
 */
export class IdentityAccess {
  private readonly listeners = new Set<SessionEndedListener>();
  private readonly activeListeners = new Set<AccountActiveListener>();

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

  /**
   * Of the given account ids, the names of those that are ACTIVE and gave at least one name.
   * Used only to create a missing public Messenger profile (MA-DEC-027); nothing else.
   */
  async publicNames(ids: readonly string[]): Promise<Map<string, PublicName>> {
    if (!ids.length) return new Map();
    const rows = await this.store.read((client) =>
      client.account.findMany({
        where: {
          id: { in: [...ids] },
          state: 'ACTIVE',
          OR: [{ givenName: { not: null } }, { familyName: { not: null } }],
        },
        select: { id: true, givenName: true, familyName: true },
      }),
    );
    return new Map(
      rows.map((row) => [row.id, { givenName: row.givenName, familyName: row.familyName }]),
    );
  }

  /**
   * Of the given account ids, the account type of those that are ACTIVE and chose one: a
   * person (`INDIVIDUAL`) or an organization (`OFFICE`). Shown on Messenger profiles
   * (MA-DEC-034); nothing else about the account leaves Identity.
   */
  async accountTypes(ids: readonly string[]): Promise<Map<string, 'INDIVIDUAL' | 'OFFICE'>> {
    if (!ids.length) return new Map();
    const rows = await this.store.read((client) =>
      client.account.findMany({
        where: { id: { in: [...ids] }, state: 'ACTIVE', onboardingIntent: { not: null } },
        select: { id: true, onboardingIntent: true },
      }),
    );
    const types = new Map<string, 'INDIVIDUAL' | 'OFFICE'>();
    for (const row of rows) {
      if (row.onboardingIntent === 'OFFICE') types.set(row.id, 'OFFICE');
      else if (row.onboardingIntent === 'USER') types.set(row.id, 'INDIVIDUAL');
    }
    return types;
  }

  /**
   * The ACTIVE account whose verified email is this address, or null (MA-DEC-040 workspace
   * invitations). The address goes in; it never comes out, and callers must answer the same
   * way whether or not an account was found.
   */
  async accountForVerifiedEmail(address: string): Promise<string | null> {
    const email = canonicalEmail(address);
    if (!email) return null;
    const row = await this.store.read((client) =>
      client.account.findUnique({
        where: { emailCanonical: email },
        select: { id: true, state: true, emailVerifiedAt: true },
      }),
    );
    return row && row.state === 'ACTIVE' && row.emailVerifiedAt ? row.id : null;
  }

  /** ACTIVE account ids after `after`, in id order: lets a module catch up (MA-DEC-027). */
  async activeAccountPage(after: string | null, limit: number): Promise<string[]> {
    const rows = await this.store.read((client) =>
      client.account.findMany({
        where: { state: 'ACTIVE', ...(after ? { id: { gt: after } } : {}) },
        orderBy: { id: 'asc' },
        take: Math.min(Math.max(limit, 1), 1000),
        select: { id: true },
      }),
    );
    return rows.map((row) => row.id);
  }

  /** Lets a module react when an ACTIVE account gets a full session (sign-in, activation). */
  onAccountActive(listener: AccountActiveListener): () => void {
    this.activeListeners.add(listener);
    return () => this.activeListeners.delete(listener);
  }

  /**
   * Called by Identity after it committed a FULL session. Listeners run in the background:
   * their failures and their time never reach the sign-in.
   */
  accountActive(accountId: string): void {
    for (const listener of this.activeListeners) {
      try {
        void Promise.resolve(listener(accountId)).catch(() => undefined);
      } catch {
        // A listener's problem is its own; the sign-in already succeeded.
      }
    }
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
