/**
 * An open audience is never listed in advance: anyone's Public content may be visible, so the
 * people behind the content a request is about to read are authorized when it reads them, in
 * batches, through the real `CandidateAccess`. Decisions live on one scope object, for one
 * viewer, for one request. Nothing is shared between viewers or requests.
 */
import { maxBlockCandidates } from '../contracts/blocking.js';
import {
  prepareCandidateWindow,
  type Candidate,
  type CandidateAccess,
  type PeopleDecision,
} from './candidate-access.js';
import { deny, type Scope } from './privacy.js';

/** The most one authorization batch may hold. */
export const audienceBatch = maxBlockCandidates;
const timeoutMs = 5000;

/** `CandidateAccess` that can also judge people who act on a post (comments, reactions). */
export interface AudienceAccess extends CandidateAccess {
  people(viewer: string, ids: readonly string[], revision: string): Promise<PeopleDecision>;
}

const open = new WeakMap<Scope, OpenAudience>();
export const openAudienceOf = (scope: Scope) => open.get(scope);

export class OpenAudience {
  private readonly decided = new Set<string>();

  private constructor(
    private readonly viewer: string,
    private readonly scope: Scope,
    private readonly access: AudienceAccess,
    private readonly stillActive: (ids: readonly string[]) => Promise<Set<string>>,
  ) {}

  static attach(
    viewer: string,
    scope: Scope,
    access: AudienceAccess,
    stillActive: (ids: readonly string[]) => Promise<Set<string>>,
  ) {
    open.set(scope, new OpenAudience(viewer, scope, access, stillActive));
  }

  private undecided(ids: Iterable<string>) {
    return [...new Set(ids)].filter((id) => id !== this.viewer && !this.decided.has(id));
  }

  private grant(id: string, connected: boolean, following: boolean) {
    this.scope.publicAuthors.push(id);
    if (connected) this.scope.connections.push(id);
    if (following) this.scope.following.push(id);
  }

  /** Judges the authors of these posts that this request has not judged yet. */
  async posts(candidates: readonly Candidate[]) {
    const wanted = new Set(this.undecided(candidates.map((c) => c.author.id)));
    if (!wanted.size) return;
    // One post stands for its author.
    const sample = new Map<string, Candidate>();
    for (const candidate of candidates)
      if (candidate.author.kind === 'person' && wanted.has(candidate.author.id))
        sample.set(candidate.author.id, candidate);
    const all = [...sample.values()];
    for (let start = 0; start < all.length; start += audienceBatch) {
      const batch = all.slice(start, start + audienceBatch);
      const window = await prepareCandidateWindow(
        this.access,
        {
          viewer: { accountId: this.viewer, serverVerified: true },
          actingAs: { kind: 'person', accountId: this.viewer },
          action: 'read',
        },
        { cursor: null, revision: this.revision() },
        async () => ({ candidates: batch, next: null }),
        timeoutMs,
      );
      if (window.kind === 'stale') deny('STATE_CONFLICT');
      if (window.kind === 'denied') deny();
      if (window.kind !== 'ready') deny('DEPENDENCY_UNAVAILABLE');
      for (const { candidate, facts } of window.eligible)
        this.grant(candidate.author.id, facts.connected, facts.viewerFollowsAuthor);
      for (const candidate of batch) this.decided.add(candidate.author.id);
    }
  }

  async people(ids: readonly string[]) {
    const wanted = this.undecided(ids);
    for (let start = 0; start < wanted.length; start += audienceBatch) {
      const batch = wanted.slice(start, start + audienceBatch);
      const answer = await this.access.people(this.viewer, batch, this.revision());
      if (answer.kind === 'stale') deny('STATE_CONFLICT');
      if (answer.kind !== 'complete') deny('DEPENDENCY_UNAVAILABLE');
      for (const id of batch) {
        const fact = answer.people.get(id);
        // Every person asked about must be answered.
        if (!fact) deny('DEPENDENCY_UNAVAILABLE');
        if (fact.eligible) this.grant(id, fact.connected, fact.following);
        this.decided.add(id);
      }
    }
  }

  /**
   * Blocks and relationships are covered by the revision the caller compares. An account can
   * stop being active without changing it, so everyone admitted is asked about again.
   */
  async verify() {
    const admitted = this.scope.publicAuthors;
    if (!admitted.length) return;
    let active: Set<string>;
    try {
      active = await this.stillActive(admitted);
    } catch {
      deny('DEPENDENCY_UNAVAILABLE');
    }
    if (admitted.some((id) => !active.has(id))) deny('STATE_CONFLICT');
  }

  private revision() {
    return this.scope.revision ?? deny('DEPENDENCY_UNAVAILABLE');
  }
}
