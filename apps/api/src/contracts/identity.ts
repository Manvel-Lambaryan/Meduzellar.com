/**
 * Shared identity vocabulary for Network and Messenger. Owned by both modules' developers;
 * it imports only Identity's public contract.
 *
 * The person IS the Identity account: professional and Messenger profiles are keyed by the
 * account id and have no id of their own. A conversation participant is the pair
 * (conversation, account). An office is a different subject and is not supported by any
 * cross-module check yet.
 */
import { z } from 'zod';
import type { Principal } from '../identity/access.js';
import type { Actor } from '../identity/actor.js';

declare const brand: unique symbol;
type Branded<Name extends string> = string & { readonly [brand]: Name };

export type AccountId = Branded<'AccountId'>;
export type OfficeId = Branded<'OfficeId'>;
export type ConversationId = Branded<'ConversationId'>;

export type SubjectRef =
  | { readonly kind: 'person'; readonly accountId: AccountId }
  | { readonly kind: 'office'; readonly officeId: OfficeId };

export type ConversationParticipant = {
  readonly conversationId: ConversationId;
  readonly accountId: AccountId;
};

/** The signed-in person, resolved on the server. Never built from client input. */
export type TrustedViewer = {
  readonly accountId: AccountId;
  readonly [brand]: 'TrustedViewer';
};

const uuid = z.guid();

/** An account id, or null for anything else (a demo id, a username, an empty value). */
export function accountId(value: unknown): AccountId | null {
  const parsed = uuid.safeParse(value);
  return parsed.success ? (parsed.data.toLowerCase() as AccountId) : null;
}

export function officeId(value: unknown): OfficeId | null {
  const parsed = uuid.safeParse(value);
  return parsed.success ? (parsed.data.toLowerCase() as OfficeId) : null;
}

export function person(value: unknown): SubjectRef | null {
  const id = accountId(value);
  return id ? { kind: 'person', accountId: id } : null;
}

function viewer(value: unknown): TrustedViewer | null {
  const id = accountId(value);
  return id ? ({ accountId: id } as TrustedViewer) : null;
}

/**
 * A viewer the server established earlier: the account of a verified actor, or the recipient a
 * server-side job is preparing content for. Never an id taken from a request.
 */
export function viewerFromVerifiedAccount(value: string): TrustedViewer | null {
  return viewer(value);
}

/** Anonymous and inactive actors are not viewers. The account intent is not a permission. */
export function viewerFromActor(actor: Actor): TrustedViewer | null {
  return actor.kind === 'active' ? viewer(actor.accountId) : null;
}

/** A Principal is already an ACTIVE account with a FULL session (IdentityAccess). */
export function viewerFromPrincipal(principal: Principal | null): TrustedViewer | null {
  return principal ? viewer(principal.accountId) : null;
}
