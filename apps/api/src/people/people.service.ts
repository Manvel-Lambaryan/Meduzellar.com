/**
 * Another person as Network shows them: an author's name beside a post, and a profile page.
 * It composes what the owning modules answer and adds no data of its own: the public name,
 * blocks and messaging rules from Messenger (MA-DEC-027), account state from Identity, the
 * owner-shared professional summary from Professional Network (D10: Network's own opt-in,
 * separate from Messenger's) and the viewer's own relationship.
 */
import { IdentityError } from '../identity/errors.js';
import type { MessengerDirectory } from '../messenger/public.js';
import type {
  ProfileService,
  RelationshipService,
  RelationshipStatus,
  SharedProfessional,
} from '../professional-network/public.js';

export type PersonCard = {
  accountId: string;
  username: string;
  displayName: string;
  accountType: 'INDIVIDUAL' | 'OFFICE' | null;
  /** The primary specialization, else the status; only if the person shares their summary. */
  title: string | null;
};

export type PersonProfile = PersonCard & {
  self: boolean;
  /** The viewer's own block. Nothing ever says that the other person blocked the viewer. */
  blockedByMe: boolean;
  professional: SharedProfessional | null;
  relationship: Omit<RelationshipStatus, 'accountId'> | null;
  canMessage: boolean;
};

type Ports = {
  identity: {
    activeAccounts(ids: readonly string[]): Promise<Set<string>>;
    accountTypes(ids: readonly string[]): Promise<Map<string, 'INDIVIDUAL' | 'OFFICE'>>;
  };
  directory: Pick<MessengerDirectory, 'people' | 'search'>;
  profiles: Pick<ProfileService, 'sharedSummaries'>;
  relationships: Pick<RelationshipService, 'statuses' | 'notices' | 'markNoticesRead'>;
  limits: { consume(name: 'networkLookup' | 'networkSearch', subject: string): Promise<void> };
};

const titleOf = (shared: SharedProfessional | undefined) =>
  shared?.specializations.find((item) => item.primary)?.label ??
  shared?.specializations[0]?.label ??
  shared?.status?.label ??
  null;

export class PeopleService {
  constructor(private readonly ports: Ports) {}

  /**
   * Names for content already on screen, up to 100 at once. Anyone who is gone, has no
   * public profile or is blocked either way is simply absent.
   */
  async cards(viewer: string, ids: readonly string[]): Promise<PersonCard[]> {
    await this.ports.limits.consume('networkLookup', viewer);
    const wanted = [...new Set(ids)];
    const [active, entries] = await Promise.all([
      this.ports.identity.activeAccounts(wanted),
      this.ports.directory.people(viewer, wanted),
    ]);
    const shown = wanted.filter((id) => {
      const entry = entries.get(id);
      return active.has(id) && entry?.profile && !entry.blockedByViewer && !entry.blocksViewer;
    });
    const [types, shared] = await Promise.all([
      this.ports.identity.accountTypes(shown),
      this.ports.profiles.sharedSummaries(shown, 'network'),
    ]);
    return shown.map((id) => ({
      accountId: id,
      username: entries.get(id)!.profile!.username,
      displayName: entries.get(id)!.profile!.displayName,
      accountType: types.get(id) ?? null,
      title: titleOf(shared.get(id)),
    }));
  }

  /**
   * Network discovery by name or username: discoverable people, never anyone blocked either
   * way. Messaging rules do not apply here; they are asked when a message is sent.
   */
  async search(
    viewer: string,
    q: string,
    cursor: string | undefined,
  ): Promise<{ items: PersonCard[]; nextCursor: string | null }> {
    await this.ports.limits.consume('networkSearch', viewer);
    const found = await this.ports.directory.search(viewer, q, cursor);
    const ids = found.items.map((item) => item.accountId);
    const active = await this.ports.identity.activeAccounts(ids);
    const shown = found.items.filter((item) => active.has(item.accountId));
    const [types, shared] = await Promise.all([
      this.ports.identity.accountTypes(shown.map((item) => item.accountId)),
      this.ports.profiles.sharedSummaries(
        shown.map((item) => item.accountId),
        'network',
      ),
    ]);
    return {
      items: shown.map((item) => ({
        ...item,
        accountType: types.get(item.accountId) ?? null,
        title: titleOf(shared.get(item.accountId)),
      })),
      nextCursor: found.nextCursor,
    };
  }

  /**
   * Network notices with the people named as they may be seen now: one about somebody since
   * blocked (either way), suspended or removed is left out, and not counted.
   */
  async notices(viewer: string) {
    const rows = await this.ports.relationships.notices(viewer);
    const cards = new Map(
      (rows.length
        ? await this.cards(
            viewer,
            rows.map((row) => row.actorId),
          )
        : []
      ).map((card) => [card.accountId, card]),
    );
    const items = rows.flatMap((row) => {
      const actor = cards.get(row.actorId);
      return actor
        ? [{ id: row.id, kind: row.kind, createdAt: row.createdAt, read: row.read, actor }]
        : [];
    });
    return { items, unread: items.filter((item) => !item.read).length };
  }

  async markNoticesRead(viewer: string, through: Date): Promise<void> {
    await this.ports.limits.consume('networkLookup', viewer);
    await this.ports.relationships.markNoticesRead(viewer, through);
  }

  /**
   * A profile page. One `NOT_FOUND` answers "no such person", "not active", "blocked you" and
   * "private": a person is visible when discoverable, or already in a conversation or a
   * relationship with the viewer. Someone the viewer blocked stays reachable by name only, so
   * that the block can be removed.
   */
  async profile(viewer: string, id: string): Promise<PersonProfile> {
    await this.ports.limits.consume('networkLookup', viewer);
    const self = id === viewer;
    const [active, entries] = await Promise.all([
      this.ports.identity.activeAccounts([id]),
      this.ports.directory.people(viewer, [id]),
    ]);
    const entry = entries.get(id);
    if (!active.has(id) || !entry?.profile) throw new IdentityError('NOT_FOUND');
    const card = {
      accountId: id,
      username: entry.profile.username,
      displayName: entry.profile.displayName,
    };
    const closed = {
      ...card,
      accountType: null,
      title: null,
      self: false,
      professional: null,
      relationship: null,
      canMessage: false,
    };
    // Asked first, so the answer does not depend on whether they blocked the viewer too.
    if (entry.blockedByViewer) return { ...closed, blockedByMe: true };
    if (entry.blocksViewer) throw new IdentityError('NOT_FOUND');
    const relationship = self
      ? null
      : ((await this.ports.relationships.statuses(viewer, [id]))[0] ?? null);
    const related =
      !!relationship &&
      (relationship.following || relationship.followedBy || relationship.connection !== 'none');
    if (!self && !entry.profile.discoverable && !entry.sharesConversation && !related)
      throw new IdentityError('NOT_FOUND');
    const [types, shared] = await Promise.all([
      this.ports.identity.accountTypes([id]),
      this.ports.profiles.sharedSummaries([id], 'network'),
    ]);
    return {
      ...card,
      accountType: types.get(id) ?? null,
      title: titleOf(shared.get(id)),
      self,
      blockedByMe: false,
      professional: shared.get(id) ?? null,
      relationship: relationship && {
        following: relationship.following,
        followedBy: relationship.followedBy,
        connection: relationship.connection,
      },
      canMessage: entry.canMessage,
    };
  }
}
