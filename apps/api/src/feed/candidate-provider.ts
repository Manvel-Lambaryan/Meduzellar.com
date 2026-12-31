import { checkBlocking, type BlockingSource } from '../contracts/blocking.js';
import { accountId, viewerFromVerifiedAccount, type TrustedViewer } from '../contracts/identity.js';
import type { RelationshipService } from '../professional-network/public.js';
import type { Candidate, CandidateAccess, PeopleDecision } from './candidate-access.js';
import type { AudienceAccess } from './open-audience.js';
import type { FeedRepository } from './repository.js';

type Identity = {
  activeAccounts(ids: readonly string[]): Promise<Set<string>>;
  validSessions(ids: readonly string[]): Promise<Set<string>>;
};
type Request = Parameters<CandidateAccess['current']>[0];

/**
 * The real `CandidateAccess`: relationship facts from Network, blocks from the platform
 * source, account and session state from Identity. Only reading is decided here: no other
 * action has an approved restriction source, and no office mapping exists. A resource
 * revision is the post's version. Visibility stays the caller's predicate over these facts.
 * Network reads go through the Feed repository, so inside a request's transaction they use
 * its connection.
 */
export class NetworkCandidateAccess implements AudienceAccess {
  constructor(
    private readonly identity: Identity,
    private readonly relationships: Pick<RelationshipService, 'revision' | 'statuses'>,
    private readonly blocking: BlockingSource,
    private readonly repository: Pick<FeedRepository, 'read'>,
  ) {}

  async current({ viewer }: Pick<Request, 'viewer'>): Promise<{ revision: string }> {
    const me = viewerFromVerifiedAccount(viewer.accountId);
    if (!me) throw new Error('Unknown viewer');
    const network = await this.repository.read((sql) =>
      this.relationships.revision(viewer.accountId, sql),
    );
    const blocks = await this.blocking.currentRevision(me.accountId, new AbortController().signal);
    return { revision: `${network}|${blocks}` };
  }

  /** Account state, relationship and blocks for at most 100 people. Null if unanswered. */
  private async facts(me: TrustedViewer, ids: readonly string[]) {
    const others = ids.filter((id) => id !== me.accountId);
    if (ids.length > 100 || others.some((id) => !accountId(id))) return null;
    const subjects = others.map((id) => ({ kind: 'person' as const, accountId: accountId(id)! }));
    // The block source also answers for account state (contract: it reports `unknown` for an
    // account that is not ACTIVE, and nothing at all for an inactive viewer), so the same
    // accounts are not read a second time. With nobody else to ask about, it is not called.
    const [alone, blocks, statuses] = await Promise.all([
      others.length ? null : this.identity.activeAccounts([me.accountId]),
      checkBlocking(this.blocking, me, subjects),
      this.repository.read((sql) => this.relationships.statuses(me.accountId, others, sql)),
    ]);
    if (blocks.outcome === 'unavailable') return null;
    const active = new Set(
      others.filter(
        (id) => blocks.stateOf({ kind: 'person', accountId: accountId(id)! }) !== 'unknown',
      ),
    );
    if (!alone || alone.has(me.accountId)) active.add(me.accountId);
    const status = new Map(statuses.map((row) => [row.accountId, row]));
    return {
      active,
      person: (id: string) => ({
        active: active.has(id),
        blocked:
          id !== me.accountId &&
          blocks.stateOf({ kind: 'person', accountId: accountId(id)! }) !== 'not-blocked',
        connected: status.get(id)?.connection === 'connected',
        following: status.get(id)?.following ?? false,
        followedBy: status.get(id)?.followedBy ?? false,
      }),
    };
  }

  async people(viewer: string, ids: readonly string[], revision: string): Promise<PeopleDecision> {
    const me = viewerFromVerifiedAccount(viewer);
    if (!me) return { kind: 'unavailable' };
    const facts = await this.facts(me, ids);
    if (!facts || !facts.active.has(viewer)) return { kind: 'unavailable' };
    // A change while the facts were read makes them unusable.
    const now = await this.current({ viewer: { accountId: viewer, serverVerified: true } });
    if (now.revision !== revision) return { kind: 'stale' };
    return {
      kind: 'complete',
      people: new Map(
        ids.map((id) => {
          const { active, blocked, connected, following } = facts.person(id);
          return [id, { eligible: active && !blocked, connected, following }];
        }),
      ),
    };
  }

  async resolve(
    request: Parameters<CandidateAccess['resolve']>[0],
    signal: AbortSignal,
  ): ReturnType<CandidateAccess['resolve']> {
    const { viewer, actingAs, action, candidates, expectedRevision } = request;
    const me = viewerFromVerifiedAccount(viewer.accountId);
    if (!me || candidates.length > 100) return { kind: 'unavailable' };
    // Facts are only accepted if the revision still matches after they were read.
    const revision = expectedRevision ?? (await this.current(request)).revision;
    const people = [
      ...new Set(candidates.filter((c) => c.author.kind === 'person').map((c) => c.author.id)),
    ];
    const found = await this.facts(me, people);
    if (!found) return { kind: 'unavailable' };
    const sessionValid = viewer.sessionRef
      ? (await this.identity.validSessions([viewer.sessionRef])).has(viewer.sessionRef)
      : viewer.serverVerified === true;
    const versions = await this.versions(candidates);
    if (signal.aborted) return { kind: 'unavailable' };
    const verdict = (yes: boolean) => (yes ? ('eligible' as const) : ('ineligible' as const));
    const facts = candidates.map((candidate) => {
      const { kind, id } = candidate.author;
      const person = kind === 'person' ? found.person(id) : null;
      const post = versions.get(candidate.id);
      return {
        id: candidate.id,
        resourceRevision: candidate.resourceRevision,
        author: verdict(person?.active ?? false),
        resource: verdict(
          !!post && post.author === id && String(post.version) === candidate.resourceRevision,
        ),
        connected: person?.connected ?? false,
        viewerFollowsAuthor: person?.following ?? false,
        authorFollowsViewer: person?.followedBy ?? false,
        viewerBlocksAuthor: person?.blocked ?? false,
        authorBlocksViewer: person?.blocked ?? false,
        officeAccess: person ? ('not-applicable' as const) : ('denied' as const),
      };
    });
    // A change while the facts were read makes them unusable.
    if ((await this.current(request)).revision !== revision) return { kind: 'stale' };
    return {
      kind: 'complete',
      revision,
      viewer: verdict(found.active.has(viewer.accountId) && sessionValid),
      actingIdentity: verdict(
        actingAs.kind === 'person' && actingAs.accountId === viewer.accountId,
      ),
      action: verdict(action === 'read'),
      facts,
    };
  }

  private async versions(candidates: readonly Candidate[]) {
    const rows = await this.repository.read(
      (sql) => sql.$queryRaw<Array<{ id: string; author: string; version: number }>>`
        SELECT id::text AS id, author_id::text AS author, version
          FROM professional_network.feed_post
         WHERE state = 'active'
           AND id = ANY(${candidates.map((c) => c.id)}::uuid[])`,
    );
    return new Map(rows.map((row) => [row.id, row]));
  }
}
