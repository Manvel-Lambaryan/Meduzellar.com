import type { Actor } from '../identity/actor.js';
import type { IdentityActors } from '../identity/actor.js';
import type { AudienceResolver, Row } from './contracts.js';
import { IdentityError } from '../identity/errors.js';
import { clearedAccounts, type BlockingSource } from '../contracts/blocking.js';
import { accountId, viewerFromVerifiedAccount } from '../contracts/identity.js';
import { z } from 'zod';
import { OpenAudience, openAudienceOf } from './open-audience.js';

export function deny(
  code:
    | 'NOT_FOUND'
    | 'STATE_CONFLICT'
    | 'FORBIDDEN'
    | 'VALIDATION_FAILED'
    | 'DEPENDENCY_UNAVAILABLE' = 'FORBIDDEN',
): never {
  throw new IdentityError(code);
}

const action = z.enum([
  'read',
  'publish',
  'comment',
  'react',
  'repost',
  'recommend',
  'vote',
  'manage',
  'share',
  'save',
  'report',
  'draft',
  'upload',
]);
export type FeedAction = z.infer<typeof action>;
export type AccountAccess =
  'active' | 'restricted' | 'suspended' | 'deactivated' | 'pending-deletion' | 'deleted';
export type Scope = Awaited<ReturnType<AudienceResolver['eligible']>>;
export type Stream = 'following' | 'projects' | 'for-you';
export type Criteria = {
  stream?: Stream | undefined;
  search?: string | undefined;
  excluded?: string[];
  hideFor?: string;
  words?: string[];
  topics?: string[];
  order?: 'relevance' | 'reactions' | 'discussed';
  scoreBefore?: number;
  types?: string[];
  authors?: string[];
  authorKinds?: string[];
  formats?: string[];
  from?: string | null;
  to?: string | null;
  after?: string | null;
  lockSelected?: boolean;
};
const empty: Scope = {
  publicAuthors: [],
  connections: [],
  following: [],
  offices: [],
  followedOffices: [],
  memberships: [],
  blockedPeople: [],
  blockedOffices: [],
};
const sorted = (xs: readonly string[] = []): string[] => [...new Set(xs)].sort();
const ids = z.array(z.string().min(1));
const legacySnapshot = z.object({
  publicAuthors: ids,
  connections: ids,
  following: ids,
  offices: ids,
  followedOffices: ids,
  memberships: ids,
  blockedPeople: ids,
  blockedOffices: ids,
  status: z
    .enum(['active', 'restricted', 'suspended', 'deactivated', 'pending-deletion', 'deleted'])
    .optional(),
  denied: z.array(action).optional(),
  eligibleProjects: ids.optional(),
  followedProjects: ids.optional(),
  excludedRecommendationAuthors: ids.optional(),
  revision: z.string().min(1).optional(),
  validUntil: z.number().finite().optional(),
  openAudience: z.boolean().optional(),
});

/** What must not change while a decision is in use. */
export function scopeSnapshot({ validUntil, ...scope }: Scope) {
  void validUntil;
  if (!scope.openAudience) return scope;
  // An open audience's lists grow as a request reads. They follow from the revision.
  const { publicAuthors, connections, following, ...rest } = scope;
  void publicAuthors;
  void connections;
  void following;
  return rest;
}
const requestSession = Symbol('Feed request session');
type RequestActor = Actor & { [requestSession]?: () => Promise<void> };

export async function resolveRequestActor(
  actors: Pick<IdentityActors, 'resolve'>,
  session: string | undefined,
): Promise<Actor> {
  let actor: Actor;
  try {
    actor = await actors.resolve(session);
  } catch {
    deny('DEPENDENCY_UNAVAILABLE');
  }
  // An invalid or expired authenticated cookie must not silently downgrade to guest.
  if (actor.kind === 'anonymous' && session !== undefined) return { kind: 'inactive' };
  if (actor.kind !== 'active' || !session) return actor;
  const verify = async () => {
    let current: Actor;
    try {
      current = await actors.resolve(session);
    } catch {
      deny('DEPENDENCY_UNAVAILABLE');
    }
    if (
      current.kind !== 'active' ||
      current.accountId !== actor.accountId ||
      current.intent !== actor.intent
    )
      deny('FORBIDDEN');
  };
  const resolved: RequestActor = { ...actor, [requestSession]: verify };
  return resolved;
}

export async function recheckRequestActor(actor: RequestActor) {
  await actor[requestSession]?.();
}
export function ownsPost(viewer: string | null, post: Pick<Row, 'author_kind' | 'author_id'>) {
  return viewer !== null && post.author_kind === 'person' && post.author_id === viewer;
}
export function canSeeIdentity(viewer: string | null, scope: Scope, id: string, kind: string) {
  return kind === 'person'
    ? id === viewer || scope.publicAuthors.includes(id)
    : kind === 'office' && scope.offices.includes(id);
}
export function canComment(
  scope: Scope,
  post: Pick<Row, 'author_kind' | 'author_id' | 'comments'>,
) {
  const { author_kind: kind, author_id: id, comments } = post;
  const connected = kind === 'person' && scope.connections.includes(id);
  const follows =
    kind === 'person'
      ? scope.following.includes(id)
      : scope.followedOffices.includes(id) || scope.memberships.includes(id);
  return (
    comments === 'Everyone' ||
    (comments === 'Connections' && connected) ||
    (comments === 'Followers' && follows) ||
    (comments === 'Connections or followers' && (connected || follows))
  );
}
export const publicShare = (post: Pick<Row, 'visibility'>) => post.visibility === 'Public';
export const canDownload = (viewer: string | null, post: Row) =>
  ownsPost(viewer, post) || post.downloads;

export class FeedPrivacy {
  constructor(
    private readonly relationships?: AudienceResolver,
    private readonly identity?: { activeAccounts(ids: readonly string[]): Promise<Set<string>> },
    private readonly blocking?: BlockingSource,
  ) {}
  /**
   * Which of these authors the platform's blocks leave visible. A block is applied on top of
   * whatever the relationship snapshot says, and anything unanswered hides the author.
   */
  private async unblocked(viewer: string, authors: string[]) {
    const others = authors.filter((id) => id !== viewer);
    if (!this.blocking || !others.length) return { authors, revision: null };
    const me = viewerFromVerifiedAccount(viewer);
    const accounts = others.map((id) => accountId(id));
    if (!me || accounts.some((id) => id === null)) deny('DEPENDENCY_UNAVAILABLE');
    const check = await clearedAccounts(
      this.blocking,
      me,
      accounts.filter((id) => id !== null),
    );
    if (!check) deny('DEPENDENCY_UNAVAILABLE');
    const cleared = new Set<string>(check.cleared);
    return {
      authors: authors.filter((id) => id === viewer || cleared.has(id)),
      revision: check.revision,
    };
  }
  async scope(viewer: string | null): Promise<Scope> {
    if (!viewer && !this.relationships) deny('DEPENDENCY_UNAVAILABLE');
    let raw: z.infer<typeof legacySnapshot> = empty;
    if (this.relationships) {
      try {
        const snapshot = legacySnapshot.safeParse(await this.relationships.eligible(viewer));
        if (!snapshot.success) deny('DEPENDENCY_UNAVAILABLE');
        raw = snapshot.data;
      } catch {
        deny('DEPENDENCY_UNAVAILABLE');
      }
    }
    if (raw.status && raw.status !== 'active' && raw.status !== 'restricted') deny();
    if (raw.status === 'restricted' && !raw.denied) deny();
    if (
      raw.validUntil !== undefined &&
      (!(raw.validUntil > Date.now()) || !Number.isFinite(raw.validUntil))
    )
      deny();
    const blocked = new Set(raw.blockedPeople);
    const excluded = new Set(raw.blockedOffices);
    let active: Set<string> | null = null;
    if (this.identity) {
      try {
        active = await this.identity.activeAccounts(
          sorted([...raw.publicAuthors, ...(viewer ? [viewer] : [])]),
        );
        if (!(active instanceof Set)) deny('DEPENDENCY_UNAVAILABLE');
      } catch {
        deny('DEPENDENCY_UNAVAILABLE');
      }
    }
    if (viewer && active && !active.has(viewer)) deny();
    const visible = sorted(
      raw.publicAuthors.filter((id) => !blocked.has(id) && (!active || active.has(id))),
    );
    const block = viewer
      ? await this.unblocked(viewer, visible)
      : { authors: visible, revision: null };
    const publicAuthors = block.authors;
    // The block revision is part of the snapshot: a change while the request runs is a
    // conflict at recheck, even if a block was added and removed again.
    const revision =
      block.revision === null ? raw.revision : `${raw.revision ?? ''}|${block.revision}`;
    const offices = sorted(raw.offices.filter((id) => !excluded.has(id)));
    const people = new Set(publicAuthors),
      organizations = new Set(offices);
    const scope: Scope = {
      publicAuthors,
      offices,
      blockedPeople: sorted(raw.blockedPeople),
      blockedOffices: sorted(raw.blockedOffices),
      connections: viewer ? sorted(raw.connections.filter((id) => people.has(id))) : [],
      following: viewer ? sorted(raw.following.filter((id) => people.has(id))) : [],
      followedOffices: viewer
        ? sorted(raw.followedOffices.filter((id) => organizations.has(id)))
        : [],
      memberships: viewer ? sorted(raw.memberships.filter((id) => organizations.has(id))) : [],
      denied: [...new Set(raw.denied)].sort(),
      ...(raw.status ? { status: raw.status } : {}),
      ...(raw.eligibleProjects ? { eligibleProjects: sorted(raw.eligibleProjects) } : {}),
      ...(raw.followedProjects ? { followedProjects: sorted(raw.followedProjects) } : {}),
      ...(raw.excludedRecommendationAuthors
        ? { excludedRecommendationAuthors: sorted(raw.excludedRecommendationAuthors) }
        : {}),
      ...(revision ? { revision } : {}),
      ...(raw.openAudience ? { openAudience: true } : {}),
      ...(raw.validUntil !== undefined ? { validUntil: raw.validUntil } : {}),
    };
    if (raw.openAudience && viewer) {
      const access = this.relationships?.access;
      const identity = this.identity;
      // An open audience without its access check or account state shows nobody.
      if (!access || !identity) deny('DEPENDENCY_UNAVAILABLE');
      OpenAudience.attach(viewer, scope, access, (ids) => identity.activeAccounts(ids));
    }
    return scope;
  }
  /** Fails if anyone an open audience admitted is no longer there. */
  async stillAdmitted(scope: Scope) {
    await openAudienceOf(scope)?.verify();
  }
  authorize(scope: Scope, action: FeedAction) {
    if (scope.denied?.includes(action)) deny();
  }
  async recheck(viewer: string | null, previous: Scope, action: FeedAction, ...also: FeedAction[]) {
    const next = await this.scope(viewer);
    this.authorize(next, action);
    for (const other of also) this.authorize(next, other);
    if (previous.validUntil !== undefined && previous.validUntil <= Date.now())
      deny('STATE_CONFLICT');
    if (JSON.stringify(scopeSnapshot(previous)) !== JSON.stringify(scopeSnapshot(next)))
      deny('STATE_CONFLICT');
    await this.stillAdmitted(previous);
  }
}
