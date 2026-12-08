/** What the Identity API's account status means for an authenticated page. */
export type SessionCheck =
  | { kind: 'active' }
  /** Signed in, but the account still has requirements (verification, phone, consent). */
  | { kind: 'incomplete' }
  | { kind: 'signed-out' }
  /** The API could not answer; callers fail closed. */
  | { kind: 'unavailable' };

type AccountStatus = { state?: unknown; requirements?: unknown };

/**
 * Full access only for an ACTIVE account with nothing left to complete. The same rule sends
 * `/account/complete` on to `/chat`, so the two pages can never redirect to each other.
 */
export function classify(status: number, body: unknown): SessionCheck {
  if (status === 401) return { kind: 'signed-out' };
  if (status !== 200 || !body || typeof body !== 'object') return { kind: 'unavailable' };
  const { state, requirements } = body as AccountStatus;
  if (!Array.isArray(requirements)) return { kind: 'unavailable' };
  return isActive(state, requirements) ? { kind: 'active' } : { kind: 'incomplete' };
}

export function isActive(state: unknown, requirements: readonly unknown[]): boolean {
  return state === 'ACTIVE' && requirements.length === 0;
}
