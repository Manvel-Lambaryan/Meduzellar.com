import { uuidv7 } from '../identity/crypto.js';
import type { Principal, PublicName } from '../identity/access.js';
import { OwnerDatabaseError } from '../owner-database.service.js';
import type { Message, MessengerProfile } from '../generated/prisma/client.js';
import type { SharedProfessional } from '../professional-network/public.js';
import type { MessageContent } from './content.js';
import { MessengerError } from './errors.js';
import type { MessengerLimits } from './limits.js';
import { displayNameOf, usernameCandidates } from './profile-seed.js';
import { likeLiteral } from './rules.js';
import type { MessengerStore, Tx } from './store.js';
import { createHash } from 'node:crypto';
import {
  decodeWaveform,
  openAudio,
  parseManifest,
  sealAudio,
  sniffAudio,
  type VoiceManifest,
  type VoiceMime,
  type VoiceStorage,
  type VoiceView,
  voiceLimits,
  voiceView,
} from './voice.js';

/** What Messenger needs from Identity (IdentityAccess implements it). */
export type AccountEligibility = {
  activeAccounts(ids: readonly string[]): Promise<Set<string>>;
  /** Names of ACTIVE accounts, only to create their public profile (MA-DEC-027). */
  publicNames(ids: readonly string[]): Promise<Map<string, PublicName>>;
  activeAccountPage(after: string | null, limit: number): Promise<string[]>;
  /** Person or organization, for the profile card (MA-DEC-034). */
  accountTypes(ids: readonly string[]): Promise<Map<string, 'INDIVIDUAL' | 'OFFICE'>>;
};

/**
 * Professional Network's read of shared summaries: only people who switched sharing on are
 * in the answer. Absent when professional profiles are not enabled.
 */
export type ProfessionalSummaries = {
  sharedSummaries(ids: readonly string[]): Promise<Map<string, SharedProfessional>>;
};

/** At most this many people per search answer (autocomplete). */
const searchPageSize = 20;

/** Online state from the real-time layer (Redis); empty when it cannot answer. */
export type PresenceReader = { online(ids: readonly string[]): Promise<Set<string>> };

export type ProfileView = {
  accountId: string;
  username: string;
  displayName: string;
  discoverable: boolean;
  showLastSeen: boolean;
};

export type PersonView = { accountId: string; username: string; displayName: string };

/**
 * A person's Messenger profile as someone else sees it (MA-DEC-034). Presence only for people
 * who share a conversation and did not block either way; last seen only when the person
 * allows it. No email, phone or account state, ever.
 */
export type PersonCardView = PersonView & {
  accountType: 'INDIVIDUAL' | 'OFFICE' | null;
  /** Null when the viewer may not see presence (no conversation, or a block either way). */
  presence: { online: boolean; lastSeenAt: string | null } | null;
  /** Null when the person shares nothing or professional profiles are off. */
  professional: SharedProfessional | null;
  /** The private conversation between the two, if there is one. */
  conversationId: string | null;
  blockedByMe: boolean;
};

export type MessageView = {
  id: string;
  conversationId: string;
  sequence: number;
  senderAccountId: string;
  mine: boolean;
  /** Only on the viewer's own messages: lets the sender match its pending copy. */
  clientMessageId: string | null;
  state: 'VISIBLE' | 'DELETED';
  /**
   * `voice` (MA-DEC-035): `text` is null and `voice` describes the recording.
   * `call` (MA-DEC-036): a voice call in the timeline; `call` says how it ended.
   */
  kind: 'text' | 'voice' | 'call';
  text: string | null;
  voice: VoiceView | null;
  call: CallRecordView | null;
  revision: number;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
};

/** A finished voice call as the timeline shows it. `mine` on the message: the viewer called. */
export type CallRecordView = {
  callId: string;
  status: 'ENDED' | 'MISSED' | 'DECLINED' | 'CANCELLED' | 'BUSY' | 'FAILED';
  /** Connected time; 0 when the call never connected. */
  durationMs: number;
};

const callStatuses: ReadonlyArray<CallRecordView['status']> = [
  'ENDED',
  'MISSED',
  'DECLINED',
  'CANCELLED',
  'BUSY',
  'FAILED',
];

function callRecordOf(json: string): CallRecordView {
  const value = JSON.parse(json) as Partial<CallRecordView> & { v?: number };
  if (
    value.v !== 1 ||
    typeof value.callId !== 'string' ||
    !callStatuses.includes(value.status as CallRecordView['status']) ||
    typeof value.durationMs !== 'number'
  )
    throw new Error('Invalid call record');
  return { callId: value.callId, status: value.status!, durationMs: value.durationMs };
}

export type ConversationView = {
  id: string;
  kind: 'private';
  peer: PersonView & { online: boolean; lastSeenAt: string | null };
  lastSequence: number;
  lastMessageAt: string | null;
  /** The viewer's own cursors. */
  delivered: number;
  read: number;
  /** The other member's cursors: Delivered and Seen come only from these. */
  peerDelivered: number;
  peerRead: number;
  unread: number;
  lastMessage: MessageView | null;
  blockedByMe: boolean;
  /** False when either side blocked the other, or the other account is no longer active. */
  canSend: boolean;
};

export type OutboxType =
  | 'conversation.created'
  | 'message.created'
  | 'message.updated'
  | 'message.deleted'
  | 'message.hidden'
  | 'receipt.updated'
  | 'block.changed';

const num = (value: bigint | number) => Number(value);
const iso = (value: Date | null) => (value ? value.toISOString() : null);

/**
 * Private messaging (MA-DEC-022). Every method authorizes the principal against the database
 * (membership, ownership, blocks, eligibility) before reading or changing anything, and writes
 * its outbox event in the same transaction. Real-time delivery happens only from the outbox,
 * after commit, so nothing is announced that is not durable.
 */
export class MessengerService {
  constructor(
    private readonly store: MessengerStore,
    private readonly content: MessageContent,
    private readonly identity: AccountEligibility,
    private readonly limits: MessengerLimits,
    private readonly presence: PresenceReader,
    private readonly professional: ProfessionalSummaries | null = null,
    /** Encrypted audio objects (MA-DEC-035); null where voice messages are unavailable. */
    private readonly voice: VoiceStorage | null = null,
  ) {}

  // ─── profiles and people ───────────────────────────────────────────────────

  async getProfile(principal: Principal): Promise<ProfileView | null> {
    // An account that became ACTIVE before MA-DEC-027 gets its profile on first use.
    await this.ensureProfile(principal.accountId);
    const profile = await this.store.read((client) =>
      client.messengerProfile.findUnique({ where: { accountId: principal.accountId } }),
    );
    return profile ? profileView(profile) : null;
  }

  async saveProfile(
    principal: Principal,
    input: { username: string; displayName: string; discoverable: boolean; showLastSeen: boolean },
  ): Promise<ProfileView> {
    await this.limits.consume('profile', principal.accountId);
    try {
      const profile = await this.store.read((client) =>
        client.messengerProfile.upsert({
          where: { accountId: principal.accountId },
          create: { accountId: principal.accountId, ...input },
          update: { ...input, updatedAt: new Date() },
        }),
      );
      return profileView(profile);
    } catch (error) {
      if (error instanceof OwnerDatabaseError && error.kind === 'CONFLICT')
        throw new MessengerError('STATE_CONFLICT', 'USERNAME_TAKEN');
      throw error;
    }
  }

  /**
   * Gives an ACTIVE account its public Messenger profile if it has none (MA-DEC-027): the name
   * it gave Identity, a username derived from it, discoverable. Idempotent and race-safe; an
   * account without a name is left to choose its own profile. Returns whether one was created.
   */
  async ensureProfile(accountId: string, known?: PublicName): Promise<boolean> {
    const exists = () =>
      this.store.read((client) =>
        client.messengerProfile.findUnique({ where: { accountId }, select: { accountId: true } }),
      );
    if (await exists()) return false;
    const name = known ?? (await this.identity.publicNames([accountId])).get(accountId);
    if (!name) return false;
    const displayName = displayNameOf(name.givenName, name.familyName);
    if (!displayName) return false;
    for (const username of usernameCandidates(displayName)) {
      try {
        await this.store.read((client) =>
          client.messengerProfile.create({ data: { accountId, username, displayName } }),
        );
        return true;
      } catch (error) {
        if (!(error instanceof OwnerDatabaseError && error.kind === 'CONFLICT')) throw error;
        // Either the profile appeared meanwhile (another request) or the username is taken.
        if (await exists()) return false;
      }
    }
    return false;
  }

  /** Creates the missing public profiles of every ACTIVE account, page by page (MA-DEC-027). */
  async provisionMissingProfiles(pageSize = 500): Promise<number> {
    let created = 0;
    let after: string | null = null;
    for (;;) {
      const ids: string[] = await this.identity.activeAccountPage(after, pageSize);
      if (!ids.length) return created;
      after = ids.at(-1)!;
      const have = await this.store.read((client) =>
        client.messengerProfile.findMany({
          where: { accountId: { in: ids } },
          select: { accountId: true },
        }),
      );
      const known = new Set(have.map((row) => row.accountId));
      const names = await this.identity.publicNames(ids.filter((id) => !known.has(id)));
      for (const [accountId, name] of names)
        if (await this.ensureProfile(accountId, name)) created += 1;
      if (ids.length < pageSize) return created;
    }
  }

  /**
   * People search for autocomplete, from one character. Case-insensitive over usernames and
   * display names in any script; ranked: exact username, exact display name, username prefix,
   * display-name or name-word prefix, then any substring; ties by username. 20 results; a cursor
   * only from three characters (fewer cannot page through everyone). Rate-limited, never the
   * caller, never someone either side blocked, only discoverable profiles of ACTIVE accounts.
   * Answers carry no email, phone or account state. `q` is already NFC, trimmed and lower case.
   */
  async searchPeople(
    principal: Principal,
    query: { q: string; cursor?: string | undefined },
  ): Promise<{ items: PersonView[]; nextCursor: string | null }> {
    await this.limits.consume('search', principal.accountId);
    await this.limits.consume('searchHour', principal.accountId);
    const q = query.q;
    const literal = likeLiteral(q);
    const pageable = [...q].length >= 3;
    const [afterRank, afterUsername] =
      pageable && query.cursor
        ? [Number(query.cursor.slice(0, 1)), query.cursor.slice(2)]
        : [-1, ''];
    const rows = await this.store.read(
      (client) =>
        client.$queryRaw<
          Array<{ account_id: string; username: string; display_name: string; rank: number }>
        >`
        SELECT s.account_id, s.username, s.display_name, s.rank
          FROM (
            SELECT p.account_id, p.username, p.display_name,
                   CASE
                     WHEN p.username = ${q} THEN 0
                     WHEN lower(p.display_name) = ${q} THEN 1
                     WHEN p.username LIKE ${literal + '%'} THEN 2
                     WHEN ' ' || translate(lower(p.display_name), '-_.', '   ')
                          LIKE ${'% ' + literal + '%'} THEN 3
                     ELSE 4
                   END AS rank
              FROM messenger.profile p
             WHERE p.discoverable
               AND p.account_id <> ${principal.accountId}::uuid
               AND (p.username LIKE ${'%' + literal + '%'}
                    OR lower(p.display_name) LIKE ${'%' + literal + '%'})
               AND NOT EXISTS (
                 SELECT 1 FROM messenger.block b
                  WHERE (b.blocker_account_id = ${principal.accountId}::uuid
                         AND b.blocked_account_id = p.account_id)
                     OR (b.blocker_account_id = p.account_id
                         AND b.blocked_account_id = ${principal.accountId}::uuid))
          ) s
         WHERE (s.rank, s.username) > (${afterRank}::int, ${afterUsername})
         ORDER BY s.rank, s.username
         LIMIT ${searchPageSize + 1}`,
    );
    const page = rows.slice(0, searchPageSize);
    const active = await this.identity.activeAccounts(page.map((row) => row.account_id));
    const last = page.at(-1);
    return {
      items: page
        .filter((row) => active.has(row.account_id))
        .map((row) => ({
          accountId: row.account_id,
          username: row.username,
          displayName: row.display_name,
        })),
      nextCursor:
        pageable && rows.length > searchPageSize && last ? `${last.rank}:${last.username}` : null,
    };
  }

  /**
   * Another person's profile card (MA-DEC-034). Visible when the person is discoverable or
   * already shares a private conversation with the viewer, the account is ACTIVE, and the
   * person did not block the viewer; otherwise 404, exactly like someone who does not exist.
   * Someone the viewer blocked stays visible from their shared conversation, without presence
   * or professional details. Rate-limited like search.
   */
  async person(principal: Principal, accountId: string): Promise<PersonCardView> {
    await this.limits.consume('search', principal.accountId);
    await this.limits.consume('searchHour', principal.accountId);
    if (accountId === principal.accountId) throw new MessengerError('NOT_FOUND');
    const pairKey = [principal.accountId, accountId].sort().join(':');
    const [profile, conversation, blocks, active] = await Promise.all([
      this.store.read((client) => client.messengerProfile.findUnique({ where: { accountId } })),
      this.store.read((client) =>
        client.conversation.findUnique({ where: { pairKey }, select: { id: true } }),
      ),
      this.blockedBetween(null, principal.accountId, accountId),
      this.identity.activeAccounts([accountId]),
    ]);
    // Blocked by them (alone or mutually): they are invisible, as in search.
    if (!profile || !active.has(accountId) || blocks.bySecond)
      throw new MessengerError('NOT_FOUND');
    if (!profile.discoverable && !conversation) throw new MessengerError('NOT_FOUND');
    if (blocks.byFirst && !conversation) throw new MessengerError('NOT_FOUND');

    const open = !blocks.any;
    const [types, online, shared] = await Promise.all([
      this.identity.accountTypes([accountId]),
      open && conversation ? this.presence.online([accountId]) : Promise.resolve(null),
      open && this.professional
        ? this.professional.sharedSummaries([accountId])
        : Promise.resolve(null),
    ]);
    const isOnline = online?.has(accountId) ?? false;
    return {
      accountId,
      username: profile.username,
      displayName: profile.displayName,
      accountType: types.get(accountId) ?? null,
      presence: online
        ? {
            online: isOnline,
            lastSeenAt: !isOnline && profile.showLastSeen ? iso(profile.lastSeenAt) : null,
          }
        : null,
      professional: shared?.get(accountId) ?? null,
      conversationId: conversation?.id ?? null,
      blockedByMe: blocks.byFirst,
    };
  }

  // ─── conversations ─────────────────────────────────────────────────────────

  private async requireProfile(accountId: string): Promise<MessengerProfile> {
    const profile = await this.store.read((client) =>
      client.messengerProfile.findUnique({ where: { accountId } }),
    );
    if (!profile) throw new MessengerError('STATE_CONFLICT', 'PROFILE_REQUIRED');
    return profile;
  }

  private async blockedBetween(tx: Tx | null, a: string, b: string) {
    const run = (client: Pick<Tx, 'messengerBlock'>) =>
      client.messengerBlock.findMany({
        where: {
          OR: [
            { blockerAccountId: a, blockedAccountId: b },
            { blockerAccountId: b, blockedAccountId: a },
          ],
        },
        select: { blockerAccountId: true },
      });
    const rows = tx ? await run(tx) : await this.store.read((client) => run(client));
    return {
      any: rows.length > 0,
      byFirst: rows.some((row) => row.blockerAccountId === a),
      bySecond: rows.some((row) => row.blockerAccountId === b),
    };
  }

  /** Opens the private conversation with a person, creating it once (race-safe). */
  async openPrivate(principal: Principal, peerAccountId: string): Promise<ConversationView> {
    await this.limits.consume('createConversation', principal.accountId);
    if (peerAccountId === principal.accountId) throw new MessengerError('VALIDATION_FAILED');
    await this.requireProfile(principal.accountId);
    const peer = await this.store.read((client) =>
      client.messengerProfile.findUnique({ where: { accountId: peerAccountId } }),
    );
    const active = await this.identity.activeAccounts([principal.accountId, peerAccountId]);
    // One answer for "no such person", "not active" and "not on Messenger" (no enumeration).
    if (!peer || !active.has(peerAccountId) || !active.has(principal.accountId))
      throw new MessengerError('NOT_FOUND');
    const pairKey = [principal.accountId, peerAccountId].sort().join(':');

    const existing = await this.store.read((client) =>
      client.conversation.findUnique({ where: { pairKey }, select: { id: true } }),
    );
    if (existing) return this.conversationFor(principal, existing.id);

    if ((await this.blockedBetween(null, principal.accountId, peerAccountId)).any)
      throw new MessengerError('FORBIDDEN', 'CANNOT_MESSAGE');
    const id = uuidv7();
    try {
      await this.store.tx(async (tx) => {
        await tx.conversation.create({
          data: {
            id,
            kind: 'PRIVATE',
            pairKey,
            members: {
              create: [{ accountId: principal.accountId }, { accountId: peerAccountId }],
            },
          },
        });
        await outbox(tx, 'conversation.created', id, {
          conversationId: id,
          members: [principal.accountId, peerAccountId],
        });
      });
      return this.conversationFor(principal, id);
    } catch (error) {
      // Both people opened the conversation at the same moment: the other insert won.
      if (!(error instanceof OwnerDatabaseError && error.kind === 'CONFLICT')) throw error;
      const winner = await this.store.read((client) =>
        client.conversation.findUnique({ where: { pairKey }, select: { id: true } }),
      );
      if (!winner) throw error;
      return this.conversationFor(principal, winner.id);
    }
  }

  /** Membership check used by every conversation-scoped operation. 404 for non-members. */
  async requireMember(accountId: string, conversationId: string) {
    const member = await this.store.read((client) =>
      client.conversationMember.findUnique({
        where: { conversationId_accountId: { conversationId, accountId } },
        include: { conversation: { include: { members: true } } },
      }),
    );
    if (!member) throw new MessengerError('NOT_FOUND');
    const peer = member.conversation.members.find((m) => m.accountId !== accountId);
    if (!peer) throw new MessengerError('NOT_FOUND');
    return { member, peer, conversation: member.conversation };
  }

  async conversationFor(principal: Principal, conversationId: string): Promise<ConversationView> {
    await this.requireMember(principal.accountId, conversationId);
    const [view] = await this.views(principal.accountId, [conversationId]);
    if (!view) throw new MessengerError('NOT_FOUND');
    return view;
  }

  /** The viewer's private conversations, most recent activity first, 50 a page. */
  async listConversations(
    principal: Principal,
    cursor: string | undefined,
  ): Promise<{ items: ConversationView[]; nextCursor: string | null }> {
    const pageSize = 50;
    const decoded = decodeCursor(cursor);
    const rows = await this.store.read(
      (client) =>
        client.$queryRaw<Array<{ id: string }>>`
        SELECT c.id
          FROM messenger.conversation_member m
          JOIN messenger.conversation c ON c.id = m.conversation_id
         WHERE m.account_id = ${principal.accountId}::uuid
           AND (${decoded === null}
                OR (coalesce(c.last_message_at, c.created_at), c.id)
                   < (${decoded?.at ?? new Date(0)}::timestamptz, ${decoded?.id ?? '00000000-0000-0000-0000-000000000000'}::uuid))
         ORDER BY coalesce(c.last_message_at, c.created_at) DESC, c.id DESC
         LIMIT ${pageSize + 1}`,
    );
    const page = rows.slice(0, pageSize);
    const items = await this.views(
      principal.accountId,
      page.map((row) => row.id),
    );
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > pageSize && last
          ? encodeCursor(last.lastMessageAt ?? (await this.createdAt(last.id)), last.id)
          : null,
    };
  }

  private async createdAt(id: string): Promise<string> {
    const row = await this.store.read((client) =>
      client.conversation.findUniqueOrThrow({ where: { id }, select: { createdAt: true } }),
    );
    return row.createdAt.toISOString();
  }

  /** Builds conversation views for one viewer, in the order given. */
  private async views(viewer: string, ids: string[]): Promise<ConversationView[]> {
    if (!ids.length) return [];
    const conversations = await this.store.read((client) =>
      client.conversation.findMany({ where: { id: { in: ids } }, include: { members: true } }),
    );
    const peers = conversations
      .map((c) => c.members.find((m) => m.accountId !== viewer)?.accountId)
      .filter((id): id is string => Boolean(id));
    const [profiles, blocks, unread, lastMessages, active, online] = await Promise.all([
      this.store.read((client) =>
        client.messengerProfile.findMany({ where: { accountId: { in: peers } } }),
      ),
      this.store.read((client) =>
        client.messengerBlock.findMany({
          where: {
            OR: [
              { blockerAccountId: viewer, blockedAccountId: { in: peers } },
              { blockerAccountId: { in: peers }, blockedAccountId: viewer },
            ],
          },
        }),
      ),
      this.store.read(
        (client) =>
          client.$queryRaw<Array<{ conversation_id: string; unread: bigint }>>`
          SELECT m.conversation_id, count(*)::bigint AS unread
            FROM messenger.message m
            JOIN messenger.conversation_member me
              ON me.conversation_id = m.conversation_id AND me.account_id = ${viewer}::uuid
           WHERE m.conversation_id = ANY(${ids}::uuid[])
             AND m.sequence > me.read_sequence
             AND m.sender_account_id <> ${viewer}::uuid
             AND m.state = 'VISIBLE'
             AND NOT EXISTS (SELECT 1 FROM messenger.message_hidden h
                              WHERE h.message_id = m.id AND h.account_id = ${viewer}::uuid)
           GROUP BY m.conversation_id`,
      ),
      this.store.read(
        (client) =>
          client.$queryRaw<Array<{ id: string }>>`
          SELECT DISTINCT ON (m.conversation_id) m.id
            FROM messenger.message m
           WHERE m.conversation_id = ANY(${ids}::uuid[])
             AND NOT EXISTS (SELECT 1 FROM messenger.message_hidden h
                              WHERE h.message_id = m.id AND h.account_id = ${viewer}::uuid)
           ORDER BY m.conversation_id, m.sequence DESC`,
      ),
      this.identity.activeAccounts(peers),
      this.presence.online(peers),
    ]);
    const lastRows = lastMessages.length
      ? await this.store.read((client) =>
          client.message.findMany({ where: { id: { in: lastMessages.map((row) => row.id) } } }),
        )
      : [];
    const byId = new Map(conversations.map((c) => [c.id, c]));
    const views: ConversationView[] = [];
    for (const id of ids) {
      const conversation = byId.get(id);
      if (!conversation) continue;
      const me = conversation.members.find((m) => m.accountId === viewer);
      const other = conversation.members.find((m) => m.accountId !== viewer);
      if (!me || !other) continue;
      const profile = profiles.find((p) => p.accountId === other.accountId);
      const blockedByMe = blocks.some((b) => b.blockerAccountId === viewer);
      const blockedEither = blocks.some(
        (b) => b.blockerAccountId === viewer || b.blockerAccountId === other.accountId,
      );
      const peerOnline = !blockedEither && online.has(other.accountId);
      const last = lastRows.find((m) => m.conversationId === id);
      views.push({
        id,
        kind: 'private',
        peer: {
          accountId: other.accountId,
          username: profile?.username ?? 'deleted',
          displayName: profile?.displayName ?? 'Meduzellar member',
          online: peerOnline,
          // Last seen only when the person allows it and nobody blocked anybody.
          lastSeenAt:
            !blockedEither && !peerOnline && profile?.showLastSeen ? iso(profile.lastSeenAt) : null,
        },
        lastSequence: num(conversation.lastSequence),
        lastMessageAt: iso(conversation.lastMessageAt),
        delivered: num(me.deliveredSequence),
        read: num(me.readSequence),
        peerDelivered: num(other.deliveredSequence),
        peerRead: num(other.readSequence),
        unread: num(unread.find((row) => row.conversation_id === id)?.unread ?? 0n),
        lastMessage: last ? this.messageView(last, viewer) : null,
        blockedByMe,
        canSend: !blockedEither && active.has(other.accountId),
      });
    }
    return views;
  }

  // ─── messages ──────────────────────────────────────────────────────────────

  messageView(message: Message, viewer: string): MessageView {
    const mine = message.senderAccountId === viewer;
    const isVoice = message.kind === 'VOICE';
    const isCall = message.kind === 'CALL';
    let text: string | null = null;
    let voice: VoiceView | null = null;
    let call: CallRecordView | null = null;
    if (message.state === 'VISIBLE' && message.ciphertext && message.wrappedKey && message.keyId) {
      const opened = this.content.open(message.id, message.revision, {
        ciphertext: message.ciphertext,
        wrappedKey: message.wrappedKey,
        keyId: message.keyId,
      });
      if (isVoice) voice = voiceView(parseManifest(opened));
      else if (isCall) call = callRecordOf(opened);
      else text = opened;
    }
    return {
      id: message.id,
      conversationId: message.conversationId,
      sequence: num(message.sequence),
      senderAccountId: message.senderAccountId,
      mine,
      clientMessageId: mine ? message.clientMessageId : null,
      state: message.state === 'DELETED' ? 'DELETED' : 'VISIBLE',
      kind: isVoice ? 'voice' : isCall ? 'call' : 'text',
      text,
      voice,
      call,
      revision: message.revision,
      createdAt: message.createdAt.toISOString(),
      editedAt: iso(message.editedAt),
      deletedAt: iso(message.deletedAt),
    };
  }

  /** History for one member: ascending by sequence, without messages they hid. */
  async history(
    principal: Principal,
    conversationId: string,
    query: { before?: number | undefined; after?: number | undefined; limit: number },
  ): Promise<{ items: MessageView[]; hasMore: boolean }> {
    await this.requireMember(principal.accountId, conversationId);
    const where = {
      conversationId,
      hiddenFor: { none: { accountId: principal.accountId } },
      ...(query.after !== undefined ? { sequence: { gt: BigInt(query.after) } } : {}),
      ...(query.before !== undefined ? { sequence: { lt: BigInt(query.before) } } : {}),
    };
    // `after` reads forward (catching up after a reconnect); otherwise the newest page.
    const forward = query.after !== undefined;
    const rows = await this.store.read((client) =>
      client.message.findMany({
        where,
        orderBy: { sequence: forward ? 'asc' : 'desc' },
        take: query.limit + 1,
      }),
    );
    const page = rows.slice(0, query.limit);
    if (!forward) page.reverse();
    return {
      items: page.map((message) => this.messageView(message, principal.accountId)),
      hasMore: rows.length > query.limit,
    };
  }

  /**
   * Durable send: answers only after the transaction committed. A retry with the same
   * clientMessageId returns the stored message (`created: false`); the same id with different
   * text is refused (409 IDEMPOTENCY_MISMATCH).
   */
  async send(
    principal: Principal,
    conversationId: string,
    input: { clientMessageId: string; text: string },
  ): Promise<{ message: MessageView; created: boolean }> {
    const { peer } = await this.requireMember(principal.accountId, conversationId);
    const hash = this.content.requestHash(input.clientMessageId, input.text);
    const previous = await this.findByClientId(principal.accountId, conversationId, input);
    if (previous) return this.replay(previous, hash, principal.accountId);

    await this.limits.consume('send', principal.accountId);
    await this.requireProfile(principal.accountId);
    const active = await this.identity.activeAccounts([peer.accountId]);
    if (!active.has(peer.accountId)) throw new MessengerError('FORBIDDEN', 'CANNOT_MESSAGE');

    const id = uuidv7();
    return this.insert(principal, conversationId, peer.accountId, {
      id,
      clientMessageId: input.clientMessageId,
      hash,
      kind: 'TEXT',
      sealed: this.content.seal(id, 1, input.text),
    });
  }

  /**
   * Stores a new message (text or voice) in one transaction: the next gap-free sequence, the
   * sender's own cursors and the outbox event. A concurrent duplicate returns the winner.
   */
  private async insert(
    principal: Principal,
    conversationId: string,
    peerAccountId: string,
    input: {
      id: string;
      clientMessageId: string;
      hash: Uint8Array<ArrayBuffer>;
      kind: 'TEXT' | 'VOICE' | 'CALL';
      sealed: ReturnType<MessageContent['seal']>;
    },
    /** False only for call records: a call that ended because of a block is still history. */
    checkBlocks = true,
  ): Promise<{ message: MessageView; created: boolean }> {
    const { id } = input;
    try {
      const message = await this.store.tx(async (tx) => {
        // Checked inside the transaction: a block that lands first wins.
        if (checkBlocks && (await this.blockedBetween(tx, principal.accountId, peerAccountId)).any)
          throw new MessengerError('FORBIDDEN', 'CANNOT_MESSAGE');
        // The row lock on the conversation serializes senders: sequences are gap-free per
        // conversation and define the order every client shows.
        const [next] = await tx.$queryRaw<Array<{ last_sequence: bigint }>>`
          UPDATE messenger.conversation
             SET last_sequence = last_sequence + 1, last_message_at = now()
           WHERE id = ${conversationId}::uuid
       RETURNING last_sequence`;
        if (!next) throw new MessengerError('NOT_FOUND');
        const created = await tx.message.create({
          data: {
            id,
            conversationId,
            sequence: next.last_sequence,
            senderAccountId: principal.accountId,
            clientMessageId: input.clientMessageId,
            requestHash: input.hash,
            kind: input.kind,
            ...input.sealed,
          },
        });
        // The sender has seen their own message.
        await tx.conversationMember.update({
          where: { conversationId_accountId: { conversationId, accountId: principal.accountId } },
          data: { deliveredSequence: next.last_sequence, readSequence: next.last_sequence },
        });
        await outbox(tx, 'message.created', id, {
          conversationId,
          messageId: id,
          sequence: num(next.last_sequence),
        });
        return created;
      });
      return { message: this.messageView(message, principal.accountId), created: true };
    } catch (error) {
      // The same request raced itself (two tabs, a fast retry): return the winner.
      if (!(error instanceof OwnerDatabaseError && error.kind === 'CONFLICT')) throw error;
      const winner = await this.findByClientId(principal.accountId, conversationId, input);
      if (!winner) throw error;
      return this.replay(winner, input.hash, principal.accountId);
    }
  }

  /**
   * Voice message (MA-DEC-035): the audio is checked (size, real container, duration),
   * encrypted and written to storage first; the message row then commits as for text. Only
   * metadata is announced in real time. A retry with the same clientMessageId and the same
   * audio returns the stored message; different audio under that id is refused (409).
   */
  async sendVoice(
    principal: Principal,
    conversationId: string,
    input: {
      clientMessageId: string;
      durationMs: number;
      waveform: string;
      contentType: string;
      audio: Buffer;
    },
  ): Promise<{ message: MessageView; created: boolean }> {
    if (!this.voice) throw new MessengerError('DEPENDENCY_UNAVAILABLE', 'VOICE_UNAVAILABLE');
    const { peer } = await this.requireMember(principal.accountId, conversationId);
    const declared = input.contentType.split(';')[0]!.trim().toLowerCase();
    const mimeType = sniffAudio(input.audio);
    if (
      !mimeType ||
      mimeType !== declared ||
      input.audio.length < voiceLimits.minBytes ||
      input.audio.length > voiceLimits.maxBytes
    )
      throw new MessengerError('VALIDATION_FAILED', 'UNSUPPORTED_AUDIO');
    const digest = createHash('sha256').update(input.audio).digest('hex');
    const hash = this.content.requestHash(
      input.clientMessageId,
      `voice:${digest}:${input.durationMs}`,
    );
    const previous = await this.findByClientId(principal.accountId, conversationId, input);
    if (previous) return this.replay(previous, hash, principal.accountId);

    await this.limits.consume('send', principal.accountId);
    await this.limits.consume('voice', principal.accountId);
    await this.requireProfile(principal.accountId);
    const active = await this.identity.activeAccounts([peer.accountId]);
    if (!active.has(peer.accountId)) throw new MessengerError('FORBIDDEN', 'CANNOT_MESSAGE');

    const id = uuidv7();
    const { object, key } = sealAudio(id, input.audio);
    const manifest: VoiceManifest = {
      v: 1,
      key: key.toString('base64'),
      mimeType: mimeType as VoiceMime,
      size: input.audio.length,
      durationMs: input.durationMs,
      waveform: decodeWaveform(input.waveform),
    };
    key.fill(0);
    await this.voice.put(id, object);
    try {
      const result = await this.insert(principal, conversationId, peer.accountId, {
        id,
        clientMessageId: input.clientMessageId,
        hash,
        kind: 'VOICE',
        sealed: this.content.seal(id, 1, JSON.stringify(manifest)),
      });
      // A concurrent duplicate won: this copy of the audio is not referenced by anything.
      if (result.message.id !== id) await this.voice.remove(id).catch(() => undefined);
      return result;
    } catch (error) {
      await this.voice.remove(id).catch(() => undefined);
      throw error;
    }
  }

  /**
   * Who may be called (MA-DEC-036): the same rules as sending a message. The caller is a
   * member with a profile, the other member is ACTIVE, and nobody blocked anybody. Returns
   * the public names both sides show.
   */
  async callParties(
    principal: Principal,
    conversationId: string,
  ): Promise<{ caller: PersonView; callee: PersonView }> {
    const { peer } = await this.requireMember(principal.accountId, conversationId);
    const own = await this.requireProfile(principal.accountId);
    const [active, blocks, other] = await Promise.all([
      this.identity.activeAccounts([peer.accountId]),
      this.blockedBetween(null, principal.accountId, peer.accountId),
      this.store.read((client) =>
        client.messengerProfile.findUnique({ where: { accountId: peer.accountId } }),
      ),
    ]);
    if (!active.has(peer.accountId) || blocks.any || !other)
      throw new MessengerError('FORBIDDEN', 'CANNOT_MESSAGE');
    const person = (profile: MessengerProfile): PersonView => ({
      accountId: profile.accountId,
      username: profile.username,
      displayName: profile.displayName,
    });
    return { caller: person(own), callee: person(other) };
  }

  /**
   * Puts a finished call into the conversation timeline, once per call (its id is the
   * clientMessageId). Sealed like any message; delivered through the outbox as usual.
   */
  async recordCall(call: {
    id: string;
    conversationId: string;
    callerAccountId: string;
    calleeAccountId: string;
    status: CallRecordView['status'];
    durationMs: number;
  }): Promise<MessageView> {
    const id = uuidv7();
    const body = JSON.stringify({
      v: 1,
      callId: call.id,
      status: call.status,
      durationMs: Math.max(0, Math.round(call.durationMs)),
    });
    const result = await this.insert(
      { accountId: call.callerAccountId } as Principal,
      call.conversationId,
      call.calleeAccountId,
      {
        id,
        clientMessageId: call.id,
        hash: this.content.requestHash(call.id, 'call'),
        kind: 'CALL',
        sealed: this.content.seal(id, 1, body),
      },
      false,
    );
    return result.message;
  }

  /**
   * The decrypted audio of a voice message, for a member who has not hidden it. Anything
   * else (not a member, hidden, deleted, not a voice message, object gone) is 404.
   */
  async voiceAudio(
    principal: Principal,
    messageId: string,
  ): Promise<{ mimeType: VoiceMime; data: Buffer }> {
    if (!this.voice) throw new MessengerError('DEPENDENCY_UNAVAILABLE', 'VOICE_UNAVAILABLE');
    const message = await this.store.read((client) =>
      client.message.findUnique({
        where: { id: messageId },
        include: { hiddenFor: { where: { accountId: principal.accountId } } },
      }),
    );
    if (!message) throw new MessengerError('NOT_FOUND');
    await this.requireMember(principal.accountId, message.conversationId);
    if (
      message.hiddenFor.length ||
      message.kind !== 'VOICE' ||
      message.state !== 'VISIBLE' ||
      !message.ciphertext ||
      !message.wrappedKey ||
      !message.keyId
    )
      throw new MessengerError('NOT_FOUND');
    const manifest = parseManifest(
      this.content.open(message.id, message.revision, {
        ciphertext: message.ciphertext,
        wrappedKey: message.wrappedKey,
        keyId: message.keyId,
      }),
    );
    const object = await this.voice.get(message.id);
    if (!object) throw new MessengerError('NOT_FOUND');
    const key = Buffer.from(manifest.key, 'base64');
    try {
      return { mimeType: manifest.mimeType, data: openAudio(message.id, key, object) };
    } finally {
      key.fill(0);
    }
  }

  private findByClientId(
    accountId: string,
    conversationId: string,
    input: { clientMessageId: string },
  ) {
    return this.store.read((client) =>
      client.message.findUnique({
        where: {
          conversationId_senderAccountId_clientMessageId: {
            conversationId,
            senderAccountId: accountId,
            clientMessageId: input.clientMessageId,
          },
        },
      }),
    );
  }

  private replay(previous: Message, hash: Uint8Array, viewer: string) {
    // Deleted since (hash erased) or different text: the id was already used for something else.
    if (
      !previous.requestHash ||
      Buffer.compare(Buffer.from(previous.requestHash), Buffer.from(hash)) !== 0
    ) {
      if (previous.state === 'DELETED')
        return { message: this.messageView(previous, viewer), created: false };
      throw new MessengerError('STATE_CONFLICT', 'IDEMPOTENCY_MISMATCH');
    }
    return { message: this.messageView(previous, viewer), created: false };
  }

  private async ownMessage(principal: Principal, messageId: string) {
    const message = await this.store.read((client) =>
      client.message.findUnique({ where: { id: messageId } }),
    );
    if (!message) throw new MessengerError('NOT_FOUND');
    const { peer } = await this.requireMember(principal.accountId, message.conversationId);
    return { message, peer };
  }

  /** Edit own visible message, with optimistic concurrency on its revision. */
  async edit(
    principal: Principal,
    messageId: string,
    input: { text: string; expectedRevision: number },
  ): Promise<MessageView> {
    await this.limits.consume('change', principal.accountId);
    const { message, peer } = await this.ownMessage(principal, messageId);
    if (message.senderAccountId !== principal.accountId) throw new MessengerError('FORBIDDEN');
    if (message.state !== 'VISIBLE') throw new MessengerError('STATE_CONFLICT', 'DELETED');
    // Only text can be edited: voice recordings (MA-DEC-035) and call records (MA-DEC-036) not.
    if (message.kind !== 'TEXT') throw new MessengerError('STATE_CONFLICT', 'NOT_EDITABLE');
    const revision = input.expectedRevision + 1;
    const sealed = this.content.seal(messageId, revision, input.text);
    const updated = await this.store.tx(async (tx) => {
      // An edit delivers new text to the other person, so a block either way refuses it, as it
      // refuses a send (checked inside the transaction: a block that lands first wins).
      // Delete for everyone stays allowed: it only removes the sender's own content.
      if ((await this.blockedBetween(tx, principal.accountId, peer.accountId)).any)
        throw new MessengerError('FORBIDDEN', 'CANNOT_MESSAGE');
      const changed = await tx.message.updateMany({
        where: { id: messageId, state: 'VISIBLE', revision: input.expectedRevision },
        data: { ...sealed, revision, editedAt: new Date() },
      });
      if (changed.count !== 1) throw new MessengerError('STATE_CONFLICT', 'REVISION_MISMATCH');
      await outbox(tx, 'message.updated', messageId, {
        conversationId: message.conversationId,
        messageId,
        revision,
      });
      return tx.message.findUniqueOrThrow({ where: { id: messageId } });
    });
    return this.messageView(updated, principal.accountId);
  }

  /**
   * Delete for me: hidden for this member on every device; unchanged for the other.
   * Delete for everyone (sender only): content, data key and request hash are erased in the
   * same transaction; a tombstone keeps the order. Both are idempotent.
   */
  async remove(principal: Principal, messageId: string, scope: 'me' | 'everyone') {
    await this.limits.consume('change', principal.accountId);
    const { message } = await this.ownMessage(principal, messageId);
    if (scope === 'me') {
      await this.store.tx(async (tx) => {
        const exists = await tx.messageHidden.findUnique({
          where: { messageId_accountId: { messageId, accountId: principal.accountId } },
        });
        if (exists) return;
        await tx.messageHidden.create({ data: { messageId, accountId: principal.accountId } });
        await outbox(tx, 'message.hidden', messageId, {
          conversationId: message.conversationId,
          messageId,
          accountId: principal.accountId,
        });
      });
      return;
    }
    if (message.senderAccountId !== principal.accountId) throw new MessengerError('FORBIDDEN');
    if (message.state === 'DELETED') {
      if (message.kind === 'VOICE') await this.voice?.remove(messageId).catch(() => undefined);
      return;
    }
    await this.store.tx(async (tx) => {
      const changed = await tx.message.updateMany({
        where: { id: messageId, state: 'VISIBLE' },
        data: {
          state: 'DELETED',
          ciphertext: null,
          wrappedKey: null,
          keyId: null,
          requestHash: null,
          deletedAt: new Date(),
        },
      });
      if (changed.count !== 1) return;
      await outbox(tx, 'message.deleted', messageId, {
        conversationId: message.conversationId,
        messageId,
      });
    });
    // The audio's key went with the sealed content; the encrypted object goes too. If this
    // fails the object stays unreadable, and the next delete attempt removes it.
    if (message.kind === 'VOICE') await this.voice?.remove(messageId).catch(() => undefined);
  }

  /**
   * Moves the viewer's delivered and read cursors forward (never back, never past the last
   * message). Read implies delivered.
   */
  async receipts(
    principal: Principal,
    conversationId: string,
    input: { delivered?: number | undefined; read?: number | undefined },
  ): Promise<{ delivered: number; read: number }> {
    await this.limits.consume('receipts', principal.accountId);
    const { member, conversation } = await this.requireMember(principal.accountId, conversationId);
    const last = num(conversation.lastSequence);
    const read = Math.min(Math.max(num(member.readSequence), input.read ?? 0), last);
    const delivered = Math.min(
      Math.max(num(member.deliveredSequence), input.delivered ?? 0, read),
      last,
    );
    if (delivered === num(member.deliveredSequence) && read === num(member.readSequence))
      return { delivered, read };
    return this.store.tx(async (tx) => {
      const [row] = await tx.$queryRaw<
        Array<{ delivered_sequence: bigint; read_sequence: bigint }>
      >`
        UPDATE messenger.conversation_member
           SET delivered_sequence = GREATEST(delivered_sequence, ${delivered}::bigint),
               read_sequence = GREATEST(read_sequence, ${read}::bigint)
         WHERE conversation_id = ${conversationId}::uuid AND account_id = ${principal.accountId}::uuid
     RETURNING delivered_sequence, read_sequence`;
      const result = { delivered: num(row!.delivered_sequence), read: num(row!.read_sequence) };
      await outbox(tx, 'receipt.updated', conversationId, {
        conversationId,
        accountId: principal.accountId,
        ...result,
      });
      return result;
    });
  }

  // ─── safety ────────────────────────────────────────────────────────────────

  /** Block or unblock a person. The blocked person is not told. */
  async setBlock(principal: Principal, accountId: string, blocked: boolean): Promise<void> {
    await this.limits.consume('block', principal.accountId);
    if (accountId === principal.accountId) throw new MessengerError('VALIDATION_FAILED');
    await this.store.tx(async (tx) => {
      const key = {
        blockerAccountId_blockedAccountId: {
          blockerAccountId: principal.accountId,
          blockedAccountId: accountId,
        },
      };
      const existing = await tx.messengerBlock.findUnique({ where: key });
      if (blocked === Boolean(existing)) return;
      if (blocked)
        await tx.messengerBlock.create({
          data: { blockerAccountId: principal.accountId, blockedAccountId: accountId },
        });
      else await tx.messengerBlock.delete({ where: key });
      await outbox(tx, 'block.changed', principal.accountId, {
        accountId: principal.accountId,
        otherAccountId: accountId,
        blocked,
      });
    });
  }

  /**
   * Stores a report reference (ids and reason, no content copy). Nobody reviews reports in
   * this scope (ACCESS_CONTROL.md §6); the evidence vault is not authorized.
   */
  async report(
    principal: Principal,
    input: { conversationId: string; messageId?: string | undefined; reason: string },
  ): Promise<{ id: string }> {
    await this.limits.consume('report', principal.accountId);
    await this.requireMember(principal.accountId, input.conversationId);
    const messageId = input.messageId;
    if (messageId) {
      const message = await this.store.read((client) =>
        client.message.findUnique({
          where: { id: messageId },
          select: { conversationId: true },
        }),
      );
      if (message?.conversationId !== input.conversationId) throw new MessengerError('NOT_FOUND');
    }
    const id = uuidv7();
    await this.store.read((client) =>
      client.messengerReport.create({
        data: {
          id,
          reporterAccountId: principal.accountId,
          conversationId: input.conversationId,
          messageId: input.messageId ?? null,
          reason: input.reason,
        },
      }),
    );
    return { id };
  }

  // ─── real-time support ─────────────────────────────────────────────────────

  /** Accounts that share a conversation with this one and are not blocked either way. */
  async contacts(accountId: string): Promise<string[]> {
    const rows = await this.store.read(
      (client) =>
        client.$queryRaw<Array<{ account_id: string }>>`
        SELECT DISTINCT other.account_id
          FROM messenger.conversation_member me
          JOIN messenger.conversation_member other
            ON other.conversation_id = me.conversation_id AND other.account_id <> me.account_id
         WHERE me.account_id = ${accountId}::uuid
           AND NOT EXISTS (
             SELECT 1 FROM messenger.block b
              WHERE (b.blocker_account_id = me.account_id AND b.blocked_account_id = other.account_id)
                 OR (b.blocker_account_id = other.account_id AND b.blocked_account_id = me.account_id))`,
    );
    return rows.map((row) => row.account_id);
  }

  /** The other member, if typing may be shown to them (member, no block either way). */
  async typingTarget(accountId: string, conversationId: string): Promise<string | null> {
    try {
      const { peer } = await this.requireMember(accountId, conversationId);
      if ((await this.blockedBetween(null, accountId, peer.accountId)).any) return null;
      return peer.accountId;
    } catch (error) {
      if (error instanceof MessengerError) return null;
      throw error;
    }
  }

  /** Stores last seen only for people who allow it; returns what contacts may see. */
  async recordLastSeen(accountId: string, at: Date): Promise<string | null> {
    const profile = await this.store.read((client) =>
      client.messengerProfile.findUnique({ where: { accountId }, select: { showLastSeen: true } }),
    );
    if (!profile) return null;
    await this.store.read((client) =>
      client.messengerProfile.update({
        where: { accountId },
        data: { lastSeenAt: profile.showLastSeen ? at : null },
      }),
    );
    return profile.showLastSeen ? at.toISOString() : null;
  }
}

function profileView(profile: MessengerProfile): ProfileView {
  return {
    accountId: profile.accountId,
    username: profile.username,
    displayName: profile.displayName,
    discoverable: profile.discoverable,
    showLastSeen: profile.showLastSeen,
  };
}

/** Outbox rows carry ids and counters only, never text (AUDIT_LOGGING.md, SECURITY_MODEL.md). */
async function outbox(
  tx: Tx,
  type: OutboxType,
  aggregateId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await tx.messengerOutboxEvent.create({
    data: { id: uuidv7(), type, aggregateId, payload: payload as never },
  });
}

function encodeCursor(at: string, id: string): string {
  return Buffer.from(`${at}|${id}`, 'utf8').toString('base64url');
}

function decodeCursor(cursor: string | undefined): { at: Date; id: string } | null {
  if (!cursor) return null;
  const [at, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const date = new Date(at ?? '');
  if (Number.isNaN(date.getTime()) || !/^[0-9a-f-]{36}$/.test(id ?? ''))
    throw new MessengerError('VALIDATION_FAILED');
  return { at: date, id: id! };
}
