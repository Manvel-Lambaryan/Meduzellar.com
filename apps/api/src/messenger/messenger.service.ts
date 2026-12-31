import { uuidv7 } from '../identity/crypto.js';
import type { Principal, PublicName } from '../identity/access.js';
import { OwnerDatabaseError } from '../owner-database.service.js';
import type { ConversationMember, Message, MessengerProfile } from '../generated/prisma/client.js';
import type { SharedProfessional } from '../professional-network/public.js';
import type { MessageContent } from './content.js';
import { MessengerError } from './errors.js';
import type { MessengerLimits } from './limits.js';
import { displayNameOf, usernameCandidates } from './profile-seed.js';
import type { MessengerStore, Tx } from './store.js';
import { createHash } from 'node:crypto';
import { searchProfiles } from './people-search.js';
import { postContent, readPostContent } from './post-reference.js';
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
import {
  attachmentView,
  type AttachmentView,
  openManifest,
  releaseAttachments,
} from './media-objects.js';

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

/** Online state from the real-time layer (Redis); empty when it cannot answer. */
export type PresenceReader = { online(ids: readonly string[]): Promise<Set<string>> };

export type ProfileView = {
  accountId: string;
  username: string;
  displayName: string;
  discoverable: boolean;
  showLastSeen: boolean;
  /** MA-DEC-037: whether contacts see this person online, typing and having read. */
  showOnline: boolean;
  showTyping: boolean;
  readReceipts: boolean;
  /** MA-DEC-039: EVERYONE, or NOBODY (only people already in a chat). Enforced on creation. */
  allowNewChats: 'EVERYONE' | 'NOBODY';
  /** MA-DEC-039: EVERYONE, CONTACTS (people this person has written to) or NOBODY. */
  allowCalls: 'EVERYONE' | 'CONTACTS' | 'NOBODY';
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

export type MessageKindView = 'text' | 'voice' | 'call' | 'media' | 'post';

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
   * `media` (MA-DEC-038): `attachments` in order, and `text` is the caption or null.
   */
  kind: MessageKindView;
  /** A shared post: its id only. `text` is what the sender wrote with it. */
  post: { id: string } | null;
  text: string | null;
  voice: VoiceView | null;
  attachments: AttachmentView[];
  call: CallRecordView | null;
  revision: number;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  /** The message this one answers, as it is now (MA-DEC-037). */
  reply: ReplyView | null;
  /** 0: written here. n: forwarded, n times on its way. Never says from whom. */
  forwardHops: number;
  reactions: ReactionView[];
  /** Grows with every reaction change, so a late event never wins over a newer one. */
  reactionVersion: number;
};

/**
 * A quoted message. Built from the original at reading time, so an edit or a deletion shows
 * in every reply. `UNAVAILABLE`: the viewer deleted it for themselves or cleared it.
 */
export type ReplyView = {
  messageId: string;
  state: 'VISIBLE' | 'DELETED' | 'UNAVAILABLE';
  sequence: number | null;
  senderAccountId: string | null;
  kind: MessageKindView | null;
  /** The beginning of the text or caption; null for anything else. */
  excerpt: string | null;
  /** The first attachment of a media message. */
  attachment: AttachmentView | null;
};

export type ReactionView = { emoji: string; accountIds: string[]; mine: boolean };

export type DraftView = {
  text: string;
  replyToMessageId: string | null;
  revision: number;
  updatedAt: string;
};

/** A quote carries at most this many characters of the original. */
const excerptLength = 160;

const forever = new Date('9999-12-31T00:00:00.000Z');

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
  /** The viewer restricted this person's messages. */
  restrictedByMe: boolean;
  /** False when either side blocked or restricted the other, or the account is not active. */
  canSend: boolean;
  // The viewer's own preferences (MA-DEC-037); the other member never learns them.
  muted: boolean;
  /** When the mute ends; null when not muted or muted until switched off. */
  mutedUntil: string | null;
  archived: boolean;
  pinnedAt: string | null;
  markedUnread: boolean;
  /** The viewer sees messages after this sequence only. */
  clearedSequence: number;
  draft: DraftView | null;
  /** Grows when a message is pinned or unpinned. */
  pinsVersion: number;
};

export type OutboxType =
  | 'conversation.created'
  | 'message.created'
  | 'message.updated'
  | 'message.deleted'
  | 'message.hidden'
  | 'receipt.updated'
  | 'block.changed'
  // MA-DEC-037
  | 'reaction.changed'
  | 'pins.changed'
  | 'conversation.updated'
  | 'profile.updated'
  // MA-DEC-038
  | 'upload.updated';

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
    readonly store: MessengerStore,
    readonly content: MessageContent,
    private readonly identity: AccountEligibility,
    readonly limits: MessengerLimits,
    private readonly presence: PresenceReader,
    private readonly professional: ProfessionalSummaries | null = null,
    /** Encrypted audio objects (MA-DEC-035); null where voice messages are unavailable. */
    private readonly voice: VoiceStorage | null = null,
  ) {}

  /** Told which media objects no message uses any more (MA-DEC-038), after the commit. */
  mediaReleased: ((objectIds: readonly string[]) => void) | null = null;
  /** Voice recordings pass the same scanner as files, where there is one. */
  scanRecording: ((audio: Buffer) => Promise<boolean>) | null = null;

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
    query: { q: string; cursor?: string | undefined; for?: 'share' | undefined },
  ): Promise<{ items: PersonView[]; nextCursor: string | null }> {
    await this.limits.consume('search', principal.accountId);
    await this.limits.consume('searchHour', principal.accountId);
    const found = await searchProfiles(this.store, principal.accountId, {
      q: query.q,
      cursor: query.cursor,
      // Somebody who could not be messaged is not offered as a recipient.
      messageableOnly: query.for === 'share',
    });
    const active = await this.identity.activeAccounts(found.rows.map((row) => row.accountId));
    return {
      items: found.rows.filter((row) => active.has(row.accountId)),
      nextCursor: found.nextCursor,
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
    const isOnline = profile.showOnline && (online?.has(accountId) ?? false);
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

  /**
   * Discoverability and what contacts may see (MA-DEC-037). Only the fields given change.
   */
  async saveSettings(
    principal: Principal,
    input: {
      discoverable?: boolean | undefined;
      showLastSeen?: boolean | undefined;
      showOnline?: boolean | undefined;
      showTyping?: boolean | undefined;
      readReceipts?: boolean | undefined;
      allowNewChats?: 'EVERYONE' | 'NOBODY' | undefined;
      allowCalls?: 'EVERYONE' | 'CONTACTS' | 'NOBODY' | undefined;
    },
  ): Promise<ProfileView> {
    await this.limits.consume('profile', principal.accountId);
    await this.requireProfile(principal.accountId);
    const data = Object.fromEntries(
      Object.entries(input).filter(([, value]) => value !== undefined),
    );
    return this.store.tx(async (tx) => {
      const profile = await tx.messengerProfile.update({
        where: { accountId: principal.accountId },
        data: {
          ...data,
          // Switching last seen off also forgets the stored time.
          ...(input.showLastSeen === false ? { lastSeenAt: null } : {}),
          updatedAt: new Date(),
        },
      });
      await outbox(tx, 'profile.updated', principal.accountId, {
        accountId: principal.accountId,
      });
      return profileView(profile);
    });
  }

  async profileOf(accountId: string): Promise<ProfileView | null> {
    const profile = await this.store.read((client) =>
      client.messengerProfile.findUnique({ where: { accountId } }),
    );
    return profile ? profileView(profile) : null;
  }

  private async requireProfile(accountId: string): Promise<MessengerProfile> {
    const profile = await this.store.read((client) =>
      client.messengerProfile.findUnique({ where: { accountId } }),
    );
    if (!profile) throw new MessengerError('STATE_CONFLICT', 'PROFILE_REQUIRED');
    return profile;
  }

  /**
   * The block check of a write, inside its transaction. Holding both profile rows until
   * commit orders it against `setBlock`, which locks the same rows exclusively: a block that
   * committed first refuses the write, and one that comes second waits for it. Writers of the
   * same pair do not wait for each other.
   */
  async refuseIfClosed(tx: Tx, a: string, b: string): Promise<void> {
    await tx.$queryRaw`SELECT account_id FROM messenger.profile
      WHERE account_id IN (${a}::uuid, ${b}::uuid)
      ORDER BY account_id FOR SHARE`;
    if (await this.closedBetween(tx, a, b)) throw new MessengerError('FORBIDDEN', 'CANNOT_MESSAGE');
  }

  /**
   * Whether the two may not communicate directly: a block, or a message restriction, in
   * either direction. A restriction stops messaging only; only blocks reach other modules.
   */
  async closedBetween(tx: Tx | null, a: string, b: string): Promise<boolean> {
    const run = (client: Pick<Tx, '$queryRaw'>) =>
      client.$queryRaw<Array<{ closed: boolean }>>`
        SELECT (EXISTS(SELECT 1 FROM messenger.block x
                 WHERE (x.blocker_account_id = ${a}::uuid AND x.blocked_account_id = ${b}::uuid)
                    OR (x.blocker_account_id = ${b}::uuid AND x.blocked_account_id = ${a}::uuid))
             OR EXISTS(SELECT 1 FROM messenger.restriction r
                 WHERE (r.restrictor_account_id = ${a}::uuid AND r.restricted_account_id = ${b}::uuid)
                    OR (r.restrictor_account_id = ${b}::uuid AND r.restricted_account_id = ${a}::uuid))
               ) AS closed`;
    const [row] = tx ? await run(tx) : await this.store.read((client) => run(client));
    return row?.closed !== false;
  }

  /** Whether the two people have a private conversation. */
  async sharesConversation(a: string, b: string): Promise<boolean> {
    const found = await this.store.read((client) =>
      client.conversation.findUnique({
        where: { pairKey: [a, b].sort().join(':') },
        select: { id: true },
      }),
    );
    return found !== null;
  }

  async blockedBetween(tx: Tx | null, a: string, b: string) {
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
    const peer = await this.requirePeer(principal, peerAccountId);
    const pairKey = pairKeyOf(principal.accountId, peerAccountId);
    const existing = await this.findPair(pairKey);
    if (existing) return this.conversationFor(principal, existing);

    await this.requireNewChat(principal, peer);
    const id = uuidv7();
    try {
      await this.store.tx(async (tx) => {
        await this.refuseIfClosed(tx, principal.accountId, peerAccountId);
        await createPair(tx, id, principal.accountId, peerAccountId);
      });
      return this.conversationFor(principal, id);
    } catch (error) {
      // Both people opened the conversation at the same moment: the other insert won.
      if (!(error instanceof OwnerDatabaseError && error.kind === 'CONFLICT')) throw error;
      const winner = await this.findPair(pairKey);
      if (!winner) throw error;
      return this.conversationFor(principal, winner);
    }
  }

  private async requirePeer(principal: Principal, peerAccountId: string) {
    if (peerAccountId === principal.accountId) throw new MessengerError('VALIDATION_FAILED');
    await this.requireProfile(principal.accountId);
    const peer = await this.store.read((client) =>
      client.messengerProfile.findUnique({ where: { accountId: peerAccountId } }),
    );
    const active = await this.identity.activeAccounts([principal.accountId, peerAccountId]);
    // One answer for "no such person", "not active" and "not on Messenger" (no enumeration).
    if (!peer || !active.has(peerAccountId) || !active.has(principal.accountId))
      throw new MessengerError('NOT_FOUND');
    return peer;
  }

  private async findPair(pairKey: string): Promise<string | null> {
    const found = await this.store.read((client) =>
      client.conversation.findUnique({ where: { pairKey }, select: { id: true } }),
    );
    return found?.id ?? null;
  }

  private async requireNewChat(principal: Principal, peer: MessengerProfile): Promise<void> {
    if (await this.closedBetween(null, principal.accountId, peer.accountId))
      throw new MessengerError('FORBIDDEN', 'CANNOT_MESSAGE');
    // MA-DEC-039: a person who takes no new chats keeps only the chats they already have.
    if (peer.allowNewChats === 'NOBODY')
      throw new MessengerError('FORBIDDEN', 'NOT_ACCEPTING_CHATS');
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
        client.$queryRaw<Array<{ id: string; at: Date }>>`
        SELECT c.id, coalesce(c.last_message_at,c.created_at) AS at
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
    // Use the key from the selection statement. A new message during view
    // hydration can move the last conversation to the front of the list.
    const last = page.at(-1);
    return {
      items,
      nextCursor: rows.length > pageSize && last ? encodeCursor(last.at, last.id) : null,
    };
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
    const [profiles, blocks, restrictions, unread, lastMessages, active, online] =
      await Promise.all([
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
        this.store.read((client) =>
          client.messengerRestriction.findMany({
            where: {
              OR: [
                { restrictorAccountId: viewer, restrictedAccountId: { in: peers } },
                { restrictorAccountId: { in: peers }, restrictedAccountId: viewer },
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
             AND m.sequence > greatest(me.read_sequence, me.cleared_sequence)
             AND m.sender_account_id <> ${viewer}::uuid
             AND m.state = 'VISIBLE'
             AND NOT EXISTS (SELECT 1 FROM messenger.message_hidden h
                              WHERE h.message_id = m.id AND h.account_id = ${viewer}::uuid)
           GROUP BY m.conversation_id`,
        ),
        this.store.read(
          (client) =>
            client.$queryRaw<Array<{ id: string }>>`
          SELECT last.id
            FROM messenger.conversation_member me
           CROSS JOIN LATERAL (
             SELECT m.id
               FROM messenger.message m
              WHERE m.conversation_id = me.conversation_id
                AND m.sequence > me.cleared_sequence
                AND NOT EXISTS (SELECT 1 FROM messenger.message_hidden h
                                 WHERE h.message_id = m.id AND h.account_id = me.account_id)
              ORDER BY m.sequence DESC
              LIMIT 1) last
           WHERE me.account_id = ${viewer}::uuid
             AND me.conversation_id = ANY(${ids}::uuid[])`,
        ),
        this.identity.activeAccounts(peers),
        this.presence.online(peers),
      ]);
    const lastRows = lastMessages.length
      ? await this.store.read((client) =>
          client.message.findMany({ where: { id: { in: lastMessages.map((row) => row.id) } } }),
        )
      : [];
    const lastViews = new Map(
      (await this.messageViews(lastRows, viewer)).map((view) => [view.conversationId, view]),
    );
    const byId = new Map(conversations.map((c) => [c.id, c]));
    const now = new Date();
    const views: ConversationView[] = [];
    for (const id of ids) {
      const conversation = byId.get(id);
      if (!conversation) continue;
      const me = conversation.members.find((m) => m.accountId === viewer);
      const other = conversation.members.find((m) => m.accountId !== viewer);
      if (!me || !other) continue;
      const profile = profiles.find((p) => p.accountId === other.accountId);
      // Only blocks between these two: blocking one person never closes another conversation.
      const blockedByMe = blocks.some(
        (b) => b.blockerAccountId === viewer && b.blockedAccountId === other.accountId,
      );
      const blockedEither =
        blockedByMe ||
        blocks.some((b) => b.blockerAccountId === other.accountId && b.blockedAccountId === viewer);
      const peerOnline =
        !blockedEither && profile?.showOnline !== false && online.has(other.accountId);
      const muted = me.mutedUntil !== null && me.mutedUntil > now;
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
        peerRead: num(other.sharedReadSequence),
        unread: num(unread.find((row) => row.conversation_id === id)?.unread ?? 0n),
        lastMessage: lastViews.get(id) ?? null,
        blockedByMe,
        restrictedByMe: restrictions.some(
          (r) => r.restrictorAccountId === viewer && r.restrictedAccountId === other.accountId,
        ),
        canSend:
          !blockedEither &&
          !restrictions.some(
            (r) =>
              (r.restrictorAccountId === viewer && r.restrictedAccountId === other.accountId) ||
              (r.restrictorAccountId === other.accountId && r.restrictedAccountId === viewer),
          ) &&
          active.has(other.accountId),
        muted,
        mutedUntil: muted && me.mutedUntil! < forever ? iso(me.mutedUntil) : null,
        archived: me.archivedAt !== null,
        pinnedAt: iso(me.pinnedAt),
        markedUnread: me.markedUnread,
        clearedSequence: num(me.clearedSequence),
        draft: this.draftView(me),
        pinsVersion: conversation.pinsVersion,
      });
    }
    return views;
  }

  // ─── messages ──────────────────────────────────────────────────────────────

  private draftView(me: ConversationMember): DraftView | null {
    if (!me.draftCiphertext || !me.draftWrappedKey || !me.draftKeyId || !me.draftUpdatedAt)
      return null;
    return {
      text: this.content.open(draftId(me.conversationId, me.accountId), me.draftRevision, {
        ciphertext: me.draftCiphertext,
        wrappedKey: me.draftWrappedKey,
        keyId: me.draftKeyId,
      }),
      replyToMessageId: me.draftReplyToId,
      revision: me.draftRevision,
      updatedAt: me.draftUpdatedAt.toISOString(),
    };
  }

  /**
   * Messages as one viewer sees them, with quotes and reactions, in the order given. The
   * caller has already decided that the viewer may see these messages; quoted originals are
   * checked here (an original the viewer hid or cleared gives nothing away).
   */
  async messageViews(messages: readonly Message[], viewer: string): Promise<MessageView[]> {
    if (!messages.length) return [];
    const replyIds = [...new Set(messages.flatMap((m) => (m.replyToId ? [m.replyToId] : [])))];
    const reacted = messages.filter((m) => m.reactionVersion > 0).map((m) => m.id);
    const [originals, members, reactions] = await Promise.all([
      replyIds.length
        ? this.store.read((client) =>
            client.message.findMany({
              where: { id: { in: replyIds } },
              include: { hiddenFor: { where: { accountId: viewer } } },
            }),
          )
        : [],
      replyIds.length
        ? this.store.read((client) =>
            client.conversationMember.findMany({
              where: {
                accountId: viewer,
                conversationId: { in: [...new Set(messages.map((m) => m.conversationId))] },
              },
              select: { conversationId: true, clearedSequence: true },
            }),
          )
        : [],
      reacted.length
        ? this.store.read((client) =>
            client.messageReaction.findMany({
              where: { messageId: { in: reacted } },
              orderBy: [{ createdAt: 'asc' }, { accountId: 'asc' }],
            }),
          )
        : [],
    ]);
    const originalById = new Map(originals.map((m) => [m.id, m]));
    const attachments = await this.attachmentsOf([...messages, ...originals]);
    const cleared = new Map(members.map((m) => [m.conversationId, m.clearedSequence]));
    const reactionsOf = new Map<string, ReactionView[]>();
    for (const row of reactions) {
      const emoji = this.content.open(reactionId(row.messageId, row.accountId), 1, row);
      const list = reactionsOf.get(row.messageId) ?? [];
      reactionsOf.set(row.messageId, list);
      let group = list.find((item) => item.emoji === emoji);
      if (!group) list.push((group = { emoji, accountIds: [], mine: false }));
      group.accountIds.push(row.accountId);
      if (row.accountId === viewer) group.mine = true;
    }
    return messages.map((message) => {
      const view = this.messageView(message, viewer);
      view.attachments = attachments.get(message.id) ?? [];
      view.reactions = reactionsOf.get(message.id) ?? [];
      if (message.replyToId) {
        const original = originalById.get(message.replyToId);
        const visible =
          original &&
          original.conversationId === message.conversationId &&
          !original.hiddenFor.length &&
          original.sequence > (cleared.get(message.conversationId) ?? 0n);
        if (!visible)
          view.reply = {
            messageId: message.replyToId,
            state: 'UNAVAILABLE',
            sequence: null,
            senderAccountId: null,
            kind: null,
            excerpt: null,
            attachment: null,
          };
        else {
          const quoted = this.messageView(original, viewer);
          view.reply = {
            messageId: original.id,
            state: quoted.state,
            sequence: quoted.sequence,
            senderAccountId: quoted.senderAccountId,
            kind: quoted.kind,
            excerpt: quoted.text ? [...quoted.text].slice(0, excerptLength).join('') : null,
            attachment: attachments.get(original.id)?.[0] ?? null,
          };
        }
      }
      return view;
    });
  }

  /** The attachments of the media messages among these, in their order (MA-DEC-038). */
  private async attachmentsOf(messages: readonly Message[]) {
    const byMessage = new Map<string, AttachmentView[]>();
    const ids = messages
      .filter((m) => m.kind === 'MEDIA' && m.state === 'VISIBLE')
      .map((m) => m.id);
    if (!ids.length) return byMessage;
    const rows = await this.store.read((client) =>
      client.attachment.findMany({
        where: { messageId: { in: [...new Set(ids)] } },
        include: { object: true },
        orderBy: { position: 'asc' },
      }),
    );
    for (const row of rows) {
      const manifest = openManifest(this.content, row.object);
      if (!manifest) continue;
      const list = byMessage.get(row.messageId) ?? [];
      byMessage.set(row.messageId, list);
      list.push(attachmentView(row, manifest));
    }
    return byMessage;
  }

  /** One message without its quote, attachments and reactions; use `messageViews` for anything shown. */
  private messageView(message: Message, viewer: string): MessageView {
    const mine = message.senderAccountId === viewer;
    const isVoice = message.kind === 'VOICE';
    const isCall = message.kind === 'CALL';
    let text: string | null = null;
    let voice: VoiceView | null = null;
    let call: CallRecordView | null = null;
    let post: MessageView['post'] = null;
    if (message.state === 'VISIBLE' && message.ciphertext && message.wrappedKey && message.keyId) {
      const opened = this.content.open(message.id, message.revision, {
        ciphertext: message.ciphertext,
        wrappedKey: message.wrappedKey,
        keyId: message.keyId,
      });
      if (isVoice) voice = voiceView(parseManifest(opened));
      else if (isCall) call = callRecordOf(opened);
      else if (message.kind === 'POST') {
        const reference = readPostContent(opened);
        post = reference ? { id: reference.postId } : null;
        text = reference?.text || null;
      }
      // A media message's text is its caption, which may be empty.
      else text = message.kind === 'MEDIA' ? opened || null : opened;
    }
    return {
      id: message.id,
      conversationId: message.conversationId,
      sequence: num(message.sequence),
      senderAccountId: message.senderAccountId,
      mine,
      clientMessageId: mine ? message.clientMessageId : null,
      state: message.state === 'DELETED' ? 'DELETED' : 'VISIBLE',
      kind: message.kind.toLowerCase() as MessageKindView,
      text,
      post,
      voice,
      attachments: [],
      call,
      revision: message.revision,
      createdAt: message.createdAt.toISOString(),
      editedAt: iso(message.editedAt),
      deletedAt: iso(message.deletedAt),
      reply: null,
      forwardHops: message.state === 'VISIBLE' ? message.forwardHops : 0,
      reactions: [],
      reactionVersion: message.reactionVersion,
    };
  }

  async oneView(message: Message, viewer: string): Promise<MessageView> {
    const [view] = await this.messageViews([message], viewer);
    return view!;
  }

  /**
   * A message this person can see right now: they are a member, did not hide it and did not
   * clear it. Everything else answers 404, like a message that does not exist.
   */
  async visibleMessage(principal: Principal, messageId: string) {
    const message = await this.store.read((client) =>
      client.message.findUnique({
        where: { id: messageId },
        include: { hiddenFor: { where: { accountId: principal.accountId } } },
      }),
    );
    if (!message) throw new MessengerError('NOT_FOUND');
    const { member, peer } = await this.requireMember(principal.accountId, message.conversationId);
    if (message.hiddenFor.length || message.sequence <= member.clearedSequence)
      throw new MessengerError('NOT_FOUND');
    return { message, member, peer };
  }

  /** History for one member: ascending by sequence, without messages they hid. */
  async history(
    principal: Principal,
    conversationId: string,
    query: {
      before?: number | undefined;
      after?: number | undefined;
      /** A window with this sequence in the middle: jumping to a message (MA-DEC-037). */
      around?: number | undefined;
      limit: number;
    },
  ): Promise<{
    items: MessageView[];
    /** More in the direction read: newer for `after`, older otherwise. */
    hasMore: boolean;
    /** Only for `around`: messages newer than this window exist. */
    hasNewer: boolean;
    /** Where `changes` continues from, taken before the page was read. */
    changeCursor: string;
  }> {
    const { member, conversation } = await this.requireMember(principal.accountId, conversationId);
    const changeCursor = `${conversation.changeSequence}.${Date.now()}`;
    const cleared = member.clearedSequence;
    const page = (
      range: { gt?: bigint; gte?: bigint; lt?: bigint },
      newest: boolean,
      take: number,
    ) =>
      this.store.read((client) =>
        client.message.findMany({
          where: {
            conversationId,
            hiddenFor: { none: { accountId: principal.accountId } },
            AND: [{ sequence: { gt: cleared } }, { sequence: range }],
          },
          orderBy: { sequence: newest ? 'desc' : 'asc' },
          take,
        }),
      );
    const answer = async (rows: Message[], hasMore: boolean, hasNewer: boolean) => ({
      items: await this.messageViews(rows, principal.accountId),
      hasMore,
      hasNewer,
      changeCursor,
    });
    if (query.around !== undefined) {
      const at = BigInt(query.around);
      const half = Math.max(1, Math.floor(query.limit / 2));
      const [older, newer] = await Promise.all([
        page({ lt: at }, true, half + 1),
        page({ gte: at }, false, half + 1),
      ]);
      return answer(
        [...older.slice(0, half).reverse(), ...newer.slice(0, half)],
        older.length > half,
        newer.length > half,
      );
    }
    // `after` reads forward (catching up after a reconnect); otherwise the newest page.
    const forward = query.after !== undefined;
    const rows = await page(
      {
        ...(query.after !== undefined ? { gt: BigInt(query.after) } : {}),
        ...(query.before !== undefined ? { lt: BigInt(query.before) } : {}),
      },
      !forward,
      query.limit + 1,
    );
    const shown = rows.slice(0, query.limit);
    if (!forward) shown.reverse();
    return answer(shown, rows.length > query.limit, false);
  }

  /**
   * Durable send: answers only after the transaction committed. A retry with the same
   * clientMessageId returns the stored message (`created: false`); the same id with different
   * text is refused (409 IDEMPOTENCY_MISMATCH).
   */
  async send(
    principal: Principal,
    conversationId: string,
    input: { clientMessageId: string; text: string; replyToMessageId?: string | undefined },
  ): Promise<{ message: MessageView; created: boolean }> {
    const { peer } = await this.requireMember(principal.accountId, conversationId);
    const hash = this.content.requestHash(
      input.clientMessageId,
      input.replyToMessageId ? `reply:${input.replyToMessageId}\n${input.text}` : input.text,
    );
    const previous = await this.findByClientId(principal.accountId, conversationId, input);
    if (previous) return this.replay(previous, hash, principal.accountId);

    await this.limits.consume('send', principal.accountId);
    await this.requireProfile(principal.accountId);
    await this.requireActive(peer.accountId);
    if (input.replyToMessageId)
      await this.requireReplyable(principal, conversationId, input.replyToMessageId);

    const id = uuidv7();
    return this.insert(principal, conversationId, peer.accountId, {
      id,
      clientMessageId: input.clientMessageId,
      hash,
      kind: 'TEXT',
      sealed: this.content.seal(id, 1, input.text),
      replyToId: input.replyToMessageId,
    });
  }

  async requireActive(accountId: string): Promise<void> {
    const active = await this.identity.activeAccounts([accountId]);
    if (!active.has(accountId)) throw new MessengerError('FORBIDDEN', 'CANNOT_MESSAGE');
  }

  /** The original must be in the same conversation, visible to the writer and not deleted. */
  async requireReplyable(principal: Principal, conversationId: string, messageId: string) {
    const found = await this.visibleMessage(principal, messageId).catch((error: unknown) => {
      if (error instanceof MessengerError && error.code === 'NOT_FOUND') return null;
      throw error;
    });
    if (
      !found ||
      found.message.conversationId !== conversationId ||
      found.message.state !== 'VISIBLE' ||
      found.message.kind === 'CALL'
    )
      throw new MessengerError('STATE_CONFLICT', 'REPLY_UNAVAILABLE');
  }

  /**
   * A post shared to one person, under every rule a text message follows. Where the two have no
   * conversation yet, it is created in the transaction that stores the message, so a share that
   * fails for any reason leaves nothing behind. The caller has checked with Feed that the sender
   * may share the post; this module only keeps the reference.
   */
  async sharePost(
    principal: Principal,
    peerAccountId: string,
    input: { clientMessageId: string; postId: string; text: string },
  ): Promise<{ conversationId: string; message: MessageView; created: boolean }> {
    const pairKey = pairKeyOf(principal.accountId, peerAccountId);
    const existing = await this.findPair(pairKey);
    if (existing) return this.sendPost(principal, existing, input);

    await this.limits.consume('createConversation', principal.accountId);
    await this.requireNewChat(principal, await this.requirePeer(principal, peerAccountId));
    await this.limits.consume('send', principal.accountId);

    const conversationId = uuidv7();
    try {
      const stored = await this.insert(principal, conversationId, peerAccountId, {
        ...this.postMessage(input),
        inTransactionBefore: (tx) =>
          createPair(tx, conversationId, principal.accountId, peerAccountId),
      });
      return { conversationId, ...stored };
    } catch (error) {
      // Another request made the conversation first: this message belongs in that one.
      if (!(error instanceof OwnerDatabaseError && error.kind === 'CONFLICT')) throw error;
      const winner = await this.findPair(pairKey);
      if (!winner) throw error;
      return this.sendPost(principal, winner, input);
    }
  }

  private postMessage(input: { clientMessageId: string; postId: string; text: string }) {
    const content = postContent({ postId: input.postId, text: input.text });
    const id = uuidv7();
    return {
      id,
      clientMessageId: input.clientMessageId,
      hash: this.content.requestHash(input.clientMessageId, `post:${content}`),
      kind: 'POST' as const,
      sealed: this.content.seal(id, 1, content),
    };
  }

  private async sendPost(
    principal: Principal,
    conversationId: string,
    input: { clientMessageId: string; postId: string; text: string },
  ): Promise<{ conversationId: string; message: MessageView; created: boolean }> {
    const { peer } = await this.requireMember(principal.accountId, conversationId);
    const message = this.postMessage(input);
    const previous = await this.findByClientId(principal.accountId, conversationId, input);
    if (previous)
      return {
        conversationId,
        ...(await this.replay(previous, message.hash, principal.accountId)),
      };

    await this.limits.consume('send', principal.accountId);
    await this.requireProfile(principal.accountId);
    await this.requireActive(peer.accountId);
    return {
      conversationId,
      ...(await this.insert(principal, conversationId, peer.accountId, message)),
    };
  }

  /**
   * Stores a new message (text or voice) in one transaction: the next gap-free sequence, the
   * sender's own cursors and the outbox event. A concurrent duplicate returns the winner.
   */
  async insert(
    principal: Principal,
    conversationId: string,
    peerAccountId: string,
    input: {
      id: string;
      clientMessageId: string;
      hash: Uint8Array<ArrayBuffer>;
      kind: 'TEXT' | 'VOICE' | 'CALL' | 'MEDIA' | 'POST';
      sealed: ReturnType<MessageContent['seal']>;
      replyToId?: string | undefined;
      forwardHops?: number;
      /** Rows the message depends on (its new conversation): written first, same transaction. */
      inTransactionBefore?: (tx: Tx) => Promise<void>;
      /** More rows that belong to the message: written with it or not at all. */
      inTransaction?: (tx: Tx, sequence: bigint) => Promise<void>;
    },
    /** False only for call records: a call that ended because of a block is still history. */
    checkBlocks = true,
  ): Promise<{ message: MessageView; created: boolean }> {
    const { id } = input;
    try {
      const message = await this.store.tx(async (tx) => {
        if (checkBlocks) await this.refuseIfClosed(tx, principal.accountId, peerAccountId);
        await input.inTransactionBefore?.(tx);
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
            replyToId: input.replyToId ?? null,
            forwardHops: input.forwardHops ?? 0,
          },
        });
        await input.inTransaction?.(tx, next.last_sequence);
        // The sender has seen their own message, but only moves "read" when nothing before it
        // was unread: forwarding into a conversation never marks it as read.
        await tx.$executeRaw`
          UPDATE messenger.conversation_member m
             SET delivered_sequence = ${next.last_sequence}::bigint,
                 read_sequence = CASE WHEN m.read_sequence >= ${next.last_sequence}::bigint - 1
                                      THEN ${next.last_sequence}::bigint ELSE m.read_sequence END,
                 shared_read_sequence =
                   CASE WHEN m.read_sequence >= ${next.last_sequence}::bigint - 1
                             AND coalesce((SELECT p.read_receipts FROM messenger.profile p
                                            WHERE p.account_id = m.account_id), true)
                             AND NOT EXISTS (SELECT 1 FROM messenger.block b
                  WHERE (b.blocker_account_id = m.account_id
                         AND b.blocked_account_id = ${peerAccountId}::uuid)
                     OR (b.blocker_account_id = ${peerAccountId}::uuid
                         AND b.blocked_account_id = m.account_id))
                        THEN ${next.last_sequence}::bigint ELSE m.shared_read_sequence END
           WHERE m.conversation_id = ${conversationId}::uuid
             AND m.account_id = ${principal.accountId}::uuid`;
        // A new message brings an archived conversation back, unless it is muted.
        const restored = await tx.$queryRaw<Array<{ account_id: string }>>`
          UPDATE messenger.conversation_member
             SET archived_at = NULL
           WHERE conversation_id = ${conversationId}::uuid
             AND archived_at IS NOT NULL
             AND (muted_until IS NULL OR muted_until <= now())
       RETURNING account_id`;
        for (const row of restored)
          await outbox(tx, 'conversation.updated', conversationId, {
            conversationId,
            accountId: row.account_id,
          });
        await outbox(tx, 'message.created', id, {
          conversationId,
          messageId: id,
          sequence: num(next.last_sequence),
        });
        return created;
      });
      return { message: await this.oneView(message, principal.accountId), created: true };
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

    if (this.scanRecording && !(await this.scanRecording(input.audio)))
      throw new MessengerError('VALIDATION_FAILED', 'UNSUPPORTED_AUDIO');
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
    const [active, closed, other] = await Promise.all([
      this.identity.activeAccounts([peer.accountId]),
      this.closedBetween(null, principal.accountId, peer.accountId),
      this.store.read((client) =>
        client.messengerProfile.findUnique({ where: { accountId: peer.accountId } }),
      ),
    ]);
    if (!active.has(peer.accountId) || closed || !other)
      throw new MessengerError('FORBIDDEN', 'CANNOT_MESSAGE');
    // MA-DEC-039: who may call. CONTACTS: the callee has written in this conversation.
    if (other.allowCalls === 'NOBODY') throw new MessengerError('FORBIDDEN', 'CALLS_NOT_ALLOWED');
    if (other.allowCalls === 'CONTACTS') {
      const written = await this.store.read((client) =>
        client.message.findFirst({
          where: { conversationId, senderAccountId: peer.accountId, kind: { not: 'CALL' } },
          select: { id: true },
        }),
      );
      if (!written) throw new MessengerError('FORBIDDEN', 'CALLS_NOT_ALLOWED');
    }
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
    const { message } = await this.visibleMessage(principal, messageId);
    if (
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

  /**
   * A voice message sent on into another conversation (MA-DEC-038): decrypted and sealed anew
   * under the new message's own key, so the copy does not depend on the original.
   */
  async forwardVoice(
    principal: Principal,
    source: { messageId: string; clientMessageId: string; hash: Uint8Array<ArrayBuffer> },
    target: { conversationId: string; peerAccountId: string; forwardHops: number },
  ): Promise<{ message: MessageView; created: boolean }> {
    const { data } = await this.voiceAudio(principal, source.messageId);
    const { message } = await this.visibleMessage(principal, source.messageId);
    if (!message.ciphertext || !message.wrappedKey || !message.keyId)
      throw new MessengerError('STATE_CONFLICT', 'DELETED');
    const manifest = parseManifest(
      this.content.open(message.id, message.revision, {
        ciphertext: message.ciphertext,
        wrappedKey: message.wrappedKey,
        keyId: message.keyId,
      }),
    );
    const id = uuidv7();
    const { object, key } = sealAudio(id, data);
    const copy: VoiceManifest = { ...manifest, key: key.toString('base64') };
    key.fill(0);
    await this.voice!.put(id, object);
    try {
      const result = await this.insert(principal, target.conversationId, target.peerAccountId, {
        id,
        clientMessageId: source.clientMessageId,
        hash: source.hash,
        kind: 'VOICE',
        sealed: this.content.seal(id, 1, JSON.stringify(copy)),
        forwardHops: target.forwardHops,
      });
      if (result.message.id !== id) await this.voice!.remove(id).catch(() => undefined);
      return result;
    } catch (error) {
      await this.voice!.remove(id).catch(() => undefined);
      throw error;
    }
  }

  findByClientId(accountId: string, conversationId: string, input: { clientMessageId: string }) {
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

  async replay(previous: Message, hash: Uint8Array, viewer: string) {
    // Deleted since (hash erased) or different text: the id was already used for something else.
    if (
      !previous.requestHash ||
      Buffer.compare(Buffer.from(previous.requestHash), Buffer.from(hash)) !== 0
    ) {
      if (previous.state === 'DELETED')
        return { message: await this.oneView(previous, viewer), created: false };
      throw new MessengerError('STATE_CONFLICT', 'IDEMPOTENCY_MISMATCH');
    }
    return { message: await this.oneView(previous, viewer), created: false };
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
    // Text and captions can be edited; recordings, call records and the attachments cannot.
    if (message.kind !== 'TEXT' && message.kind !== 'MEDIA')
      throw new MessengerError('STATE_CONFLICT', 'NOT_EDITABLE');
    if (!input.text && message.kind === 'TEXT') throw new MessengerError('VALIDATION_FAILED');
    const revision = input.expectedRevision + 1;
    const sealed = this.content.seal(messageId, revision, input.text);
    const updated = await this.store.tx(async (tx) => {
      // An edit delivers new text to the other person, so a block either way refuses it, as it
      // refuses a send. Delete for everyone stays allowed: it only removes the sender's own
      // content.
      await this.refuseIfClosed(tx, principal.accountId, peer.accountId);
      const changeSequence = await nextChange(tx, message.conversationId);
      const changed = await tx.message.updateMany({
        where: { id: messageId, state: 'VISIBLE', revision: input.expectedRevision },
        data: { ...sealed, revision, editedAt: new Date(), changeSequence },
      });
      if (changed.count !== 1) throw new MessengerError('STATE_CONFLICT', 'REVISION_MISMATCH');
      await outbox(tx, 'message.updated', messageId, {
        conversationId: message.conversationId,
        messageId,
        revision,
      });
      return tx.message.findUniqueOrThrow({ where: { id: messageId } });
    });
    return this.oneView(updated, principal.accountId);
  }

  /**
   * Delete for me: hidden for this member on every device; unchanged for the other.
   * Delete for everyone (sender only): content, data key, request hash, reactions and pin are
   * erased in the same transaction; a tombstone keeps the order. Both are idempotent, and a
   * list is all or nothing: one message the caller may not delete refuses the whole request.
   */
  async remove(principal: Principal, messageIds: readonly string[], scope: 'me' | 'everyone') {
    await this.limits.consume('change', principal.accountId);
    const messages = await this.store.read((client) =>
      client.message.findMany({ where: { id: { in: [...messageIds] } } }),
    );
    if (messages.length !== messageIds.length) throw new MessengerError('NOT_FOUND');
    for (const conversationId of new Set(messages.map((m) => m.conversationId)))
      await this.requireMember(principal.accountId, conversationId);
    if (
      scope === 'everyone' &&
      messages.some((m) => m.senderAccountId !== principal.accountId || m.kind === 'CALL')
    )
      throw new MessengerError('FORBIDDEN');
    // A fixed order of conversations, so two bulk deletions never wait for each other.
    messages.sort((a, b) =>
      a.conversationId === b.conversationId
        ? Number(a.sequence - b.sequence)
        : a.conversationId < b.conversationId
          ? -1
          : 1,
    );
    if (scope === 'me') {
      await this.store.tx(async (tx) => {
        const hidden = await tx.messageHidden.createManyAndReturn({
          data: messages.map((m) => ({ messageId: m.id, accountId: principal.accountId })),
          skipDuplicates: true,
          select: { messageId: true },
        });
        const fresh = new Set(hidden.map((row) => row.messageId));
        await outboxMany(
          tx,
          messages
            .filter((m) => fresh.has(m.id))
            .map((m) => ({
              type: 'message.hidden',
              aggregateId: m.id,
              payload: {
                conversationId: m.conversationId,
                messageId: m.id,
                accountId: principal.accountId,
              },
            })),
        );
      });
      return;
    }
    const released = await this.store.tx(async (tx) => {
      const gone: string[] = [];
      for (const conversationId of new Set(messages.map((m) => m.conversationId))) {
        const changeSequence = await nextChange(tx, conversationId);
        const deleted = await tx.message.updateManyAndReturn({
          where: {
            id: {
              in: messages.filter((m) => m.conversationId === conversationId).map((m) => m.id),
            },
            state: 'VISIBLE',
          },
          data: {
            state: 'DELETED',
            ciphertext: null,
            wrappedKey: null,
            keyId: null,
            requestHash: null,
            replyToId: null,
            forwardHops: 0,
            reactionVersion: { increment: 1 },
            changeSequence,
            deletedAt: new Date(),
          },
          select: { id: true },
        });
        const ids = deleted.map((row) => row.id);
        if (!ids.length) continue;
        gone.push(...ids);
        await tx.messageReaction.deleteMany({ where: { messageId: { in: ids } } });
        const unpinned = await tx.pinnedMessage.deleteMany({ where: { messageId: { in: ids } } });
        await outboxMany(
          tx,
          ids.map((id) => ({
            type: 'message.deleted',
            aggregateId: id,
            payload: { conversationId, messageId: id },
          })),
        );
        if (unpinned.count) await pinsChanged(tx, conversationId);
      }
      // Last, after every conversation's lock. Files another message still uses stay.
      return releaseAttachments(tx, gone);
    });
    if (released.length) this.mediaReleased?.(released);
    // The audio's key went with the sealed content; the encrypted object goes too. If this
    // fails the object stays unreadable, and the next delete attempt removes it.
    for (const message of messages)
      if (message.kind === 'VOICE') await this.voice?.remove(message.id).catch(() => undefined);
  }

  /**
   * Moves the viewer's delivered and read cursors forward (never back, never past the last
   * message). Read implies delivered.
   */
  async receipts(
    principal: Principal,
    conversationId: string,
    input: { delivered?: number | undefined; read?: number | undefined },
  ): Promise<{ delivered: number; read: number; unread: number }> {
    await this.limits.consume('receipts', principal.accountId);
    const { peer } = await this.requireMember(principal.accountId, conversationId);
    await this.store.tx(async (tx) => {
      // Orders this read against a block of the pair, taken before the member row as every
      // message write does.
      await tx.$queryRaw`SELECT account_id FROM messenger.profile
        WHERE account_id IN (${principal.accountId}::uuid, ${peer.accountId}::uuid)
        ORDER BY account_id FOR SHARE`;
      const blocked = (await this.blockedBetween(tx, principal.accountId, peer.accountId)).any;
      // The preference UPDATE locks this same viewer row. Decide even an
      // unchanged cursor's effect on a mark only after acquiring that lock.
      const [member] = await tx.$queryRaw<
        {
          readSequence: bigint;
          deliveredSequence: bigint;
          markedUnread: boolean;
          lastSequence: bigint;
        }[]
      >`
        SELECT m.read_sequence AS "readSequence",m.delivered_sequence AS "deliveredSequence",
               m.marked_unread AS "markedUnread", c.last_sequence AS "lastSequence"
          FROM messenger.conversation_member m JOIN messenger.conversation c ON c.id=m.conversation_id
         WHERE m.conversation_id=${conversationId}::uuid AND m.account_id=${principal.accountId}::uuid
         FOR UPDATE OF m`;
      if (!member) throw new MessengerError('NOT_FOUND');
      const last = num(member.lastSequence);
      const read = Math.min(Math.max(num(member.readSequence), input.read ?? 0), last);
      const delivered = Math.min(
        Math.max(num(member.deliveredSequence), input.delivered ?? 0, read),
        last,
      );
      // Looking at a conversation the person marked as unread takes the mark away.
      const unmark = member.markedUnread && input.read !== undefined;
      const advanced =
        delivered !== num(member.deliveredSequence) || read !== num(member.readSequence);
      if (advanced || unmark) {
        const profile = await tx.messengerProfile.findUnique({
          where: { accountId: principal.accountId },
          select: { readReceipts: true },
        });
        // Across a block the reader's cursors move privately; nothing new is ever shown.
        const share = profile?.readReceipts === true && !blocked;
        const [row] = await tx.$queryRaw<
          Array<{ delivered_sequence: bigint; read_sequence: bigint; shared: bigint }>
        >`
          UPDATE messenger.conversation_member
             SET delivered_sequence = GREATEST(delivered_sequence, ${delivered}::bigint),
                 read_sequence = GREATEST(read_sequence, ${read}::bigint),
                 shared_read_sequence = CASE WHEN ${share} AND ${read}::bigint > read_sequence
                                             THEN ${read}::bigint ELSE shared_read_sequence END,
                 marked_unread = marked_unread AND NOT ${unmark}
           WHERE conversation_id = ${conversationId}::uuid
             AND account_id = ${principal.accountId}::uuid
       RETURNING delivered_sequence, read_sequence, shared_read_sequence AS shared`;
        // Reading an already-read chat can remove a private mark without moving
        // either cursor. Only the reader's other devices should receive that change.
        if (unmark)
          await outbox(tx, 'conversation.updated', conversationId, {
            conversationId,
            accountId: principal.accountId,
          });
        if (advanced)
          await outbox(tx, 'receipt.updated', conversationId, {
            conversationId,
            accountId: principal.accountId,
            delivered: num(row!.delivered_sequence),
            read: num(row!.read_sequence),
            // All the other member is told: it stands still while receipts are off.
            sharedRead: num(row!.shared),
          });
      }
    });
    return this.ownReceipt(principal.accountId, conversationId);
  }

  /** The viewer's cursors and unread count now: what their other tabs and devices show. */
  async ownReceipt(accountId: string, conversationId: string) {
    const [row] = await this.store.read(
      (client) =>
        client.$queryRaw<Array<{ delivered: bigint; read: bigint; unread: bigint }>>`
        SELECT me.delivered_sequence AS delivered, me.read_sequence AS read,
               (SELECT count(*) FROM messenger.message m
                 WHERE m.conversation_id = me.conversation_id
                   AND m.sequence > greatest(me.read_sequence, me.cleared_sequence)
                   AND m.sender_account_id <> me.account_id
                   AND m.state = 'VISIBLE'
                   AND NOT EXISTS (SELECT 1 FROM messenger.message_hidden h
                                    WHERE h.message_id = m.id AND h.account_id = me.account_id)
               )::bigint AS unread
          FROM messenger.conversation_member me
         WHERE me.conversation_id = ${conversationId}::uuid AND me.account_id = ${accountId}::uuid`,
    );
    if (!row) throw new MessengerError('NOT_FOUND');
    return { delivered: num(row.delivered), read: num(row.read), unread: num(row.unread) };
  }

  // ─── safety ────────────────────────────────────────────────────────────────

  /** Block or unblock a person. The blocked person is not told. */
  async setBlock(principal: Principal, accountId: string, blocked: boolean): Promise<void> {
    await this.limits.consume('block', principal.accountId);
    if (accountId === principal.accountId) throw new MessengerError('VALIDATION_FAILED');
    await this.store.tx(async (tx) => {
      // Serialize either direction of a block with publication on every gateway.
      await tx.$queryRaw`SELECT account_id FROM messenger.profile
        WHERE account_id IN (${principal.accountId}::uuid, ${accountId}::uuid)
        ORDER BY account_id FOR UPDATE`;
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

  /**
   * Restrict Messages: no direct messages, calls or reactions between the two until the one
   * who restricted removes it. Independent of blocks and of the other person's restriction.
   */
  async setRestriction(principal: Principal, accountId: string, restricted: boolean) {
    await this.limits.consume('block', principal.accountId);
    if (accountId === principal.accountId) throw new MessengerError('VALIDATION_FAILED');
    await this.store.tx(async (tx) => {
      // The same rows a write holds shared: a restriction and a send are ordered.
      await tx.$queryRaw`SELECT account_id FROM messenger.profile
        WHERE account_id IN (${principal.accountId}::uuid, ${accountId}::uuid)
        ORDER BY account_id FOR UPDATE`;
      const own = { restrictorAccountId: principal.accountId, restrictedAccountId: accountId };
      const changed = restricted
        ? await tx.messengerRestriction.createMany({ data: [own], skipDuplicates: true })
        : await tx.messengerRestriction.deleteMany({ where: own });
      if (!changed.count) return;
      const conversation = await tx.conversation.findUnique({
        where: { pairKey: [principal.accountId, accountId].sort().join(':') },
        select: { id: true },
      });
      if (!conversation) return;
      // Both sides read the conversation again and learn only whether they can write.
      for (const member of [principal.accountId, accountId])
        await outbox(tx, 'conversation.updated', conversation.id, {
          conversationId: conversation.id,
          accountId: member,
        });
    });
  }

  /** The people whose messages the caller restricted, newest first. */
  async restrictedPeople(principal: Principal): Promise<string[]> {
    const rows = await this.store.read((client) =>
      client.messengerRestriction.findMany({
        where: { restrictorAccountId: principal.accountId },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: { restrictedAccountId: true },
      }),
    );
    return rows.map((row) => row.restrictedAccountId);
  }

  /** The people the caller blocked, newest first, with their public names (MA-DEC-039). */
  async blockedPeople(principal: Principal): Promise<Array<PersonView & { blockedAt: string }>> {
    const rows = await this.store.read((client) =>
      client.messengerBlock.findMany({
        where: { blockerAccountId: principal.accountId },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    );
    if (!rows.length) return [];
    const profiles = await this.store.read((client) =>
      client.messengerProfile.findMany({
        where: { accountId: { in: rows.map((row) => row.blockedAccountId) } },
      }),
    );
    const byId = new Map(profiles.map((profile) => [profile.accountId, profile]));
    return rows.flatMap((row) => {
      const profile = byId.get(row.blockedAccountId);
      return profile
        ? [
            {
              accountId: profile.accountId,
              username: profile.username,
              displayName: profile.displayName,
              blockedAt: row.createdAt.toISOString(),
            },
          ]
        : [];
    });
  }

  /**
   * What the caller's own uploads take in storage (MA-DEC-039 Data & Storage): stored objects
   * the caller uploaded, by kind. Removed and purged objects do not count.
   */
  async storageUsage(principal: Principal): Promise<{
    totalBytes: number;
    byKind: Array<{ kind: string; count: number; bytes: number }>;
  }> {
    const rows = await this.store.read((client) =>
      client.mediaObject.groupBy({
        by: ['kind'],
        where: { ownerAccountId: principal.accountId, state: 'READY', purgedAt: null },
        _count: { _all: true },
        _sum: { size: true },
      }),
    );
    const voices = await this.store.read((client) =>
      client.message.count({
        where: { senderAccountId: principal.accountId, kind: 'VOICE', state: 'VISIBLE' },
      }),
    );
    const byKind = rows.map((row) => ({
      kind: row.kind.toLowerCase(),
      count: row._count._all,
      bytes: Number(row._sum.size ?? 0),
    }));
    // Voice messages live in their own store; their sizes are sealed with the message.
    byKind.push({ kind: 'voice', count: voices, bytes: 0 });
    return { totalBytes: byKind.reduce((sum, item) => sum + item.bytes, 0), byKind };
  }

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

  /** Hold the publisher's profile lock through synchronous enqueue. The separate
   * membership query sees blocks committed while waiting for the lock. */
  async publishRealtime(
    accountId: string,
    candidates: string[],
    conversationId: string | null,
    publish: (
      target: string,
      profile: Pick<MessengerProfile, 'showOnline' | 'showLastSeen' | 'lastSeenAt'>,
    ) => undefined,
  ): Promise<void> {
    if (!candidates.length) return;
    await this.store.tx(async (tx) => {
      const locked = await tx.$queryRaw<
        { account_id: string }[]
      >`SELECT account_id FROM messenger.profile
        WHERE account_id=${accountId}::uuid FOR SHARE`;
      if (!locked.length) return;
      const profile = await tx.messengerProfile.findUnique({ where: { accountId } });
      if (!profile || (conversationId && !profile.showTyping)) return;
      // Serialize the final enqueue with conversation updates. Redis coordination is already done.
      if (conversationId)
        await tx.$queryRaw`SELECT id FROM messenger.conversation WHERE id=${conversationId}::uuid FOR UPDATE`;
      const targets = await tx.$queryRaw<{ account_id: string }[]>`
        SELECT other.account_id FROM messenger.conversation_member me
        JOIN messenger.conversation_member other ON other.conversation_id=me.conversation_id
        WHERE me.account_id=${accountId}::uuid AND other.account_id<>me.account_id
          AND other.account_id=ANY(${candidates}::uuid[])
          AND (${conversationId}::uuid IS NULL OR me.conversation_id=${conversationId}::uuid)
          AND NOT EXISTS (SELECT 1 FROM messenger.block b
            WHERE (b.blocker_account_id=me.account_id AND b.blocked_account_id=other.account_id)
               OR (b.blocker_account_id=other.account_id AND b.blocked_account_id=me.account_id))
          -- Typing is part of writing (conversationId set); presence is not restricted.
          AND (${conversationId}::uuid IS NULL OR NOT EXISTS (SELECT 1 FROM messenger.restriction r
            WHERE (r.restrictor_account_id=me.account_id AND r.restricted_account_id=other.account_id)
               OR (r.restrictor_account_id=other.account_id AND r.restricted_account_id=me.account_id)))
          FOR SHARE OF me, other`;
      for (const target of new Set(targets.map((row) => row.account_id))) publish(target, profile);
    });
  }

  /** The other member, if typing may be shown to them (member, sharing it, no block). */
  async typingTarget(accountId: string, conversationId: string): Promise<string | null> {
    try {
      const { peer } = await this.requireMember(accountId, conversationId);
      if (await this.closedBetween(null, accountId, peer.accountId)) return null;
      if (!(await this.profileOf(accountId))?.showTyping) return null;
      return peer.accountId;
    } catch (error) {
      if (error instanceof MessengerError) return null;
      throw error;
    }
  }

  /** Stores last seen only for people who allow it; returns what contacts may see. */
  async recordLastSeen(accountId: string, at: Date): Promise<string | null> {
    const updated = await this.store.read((client) =>
      client.messengerProfile.updateMany({
        where: { accountId, showLastSeen: true },
        data: { lastSeenAt: at },
      }),
    );
    return updated.count === 1 ? at.toISOString() : null;
  }
}

function profileView(profile: MessengerProfile): ProfileView {
  return {
    accountId: profile.accountId,
    username: profile.username,
    displayName: profile.displayName,
    discoverable: profile.discoverable,
    showLastSeen: profile.showLastSeen,
    showOnline: profile.showOnline,
    showTyping: profile.showTyping,
    readReceipts: profile.readReceipts,
    allowNewChats: profile.allowNewChats === 'NOBODY' ? 'NOBODY' : 'EVERYONE',
    allowCalls:
      profile.allowCalls === 'NOBODY' || profile.allowCalls === 'CONTACTS'
        ? profile.allowCalls
        : 'EVERYONE',
  };
}

/** What a sealed reaction or draft is bound to, in place of a message id. */
export const reactionId = (messageId: string, accountId: string) =>
  `reaction:${messageId}:${accountId}`;
export const draftId = (conversationId: string, accountId: string) =>
  `draft:${conversationId}:${accountId}`;

/**
 * The next change number of a conversation. Takes its row lock until commit, so changes become
 * visible in the order of their numbers and a client's cursor never skips one.
 */
export async function nextChange(tx: Tx, conversationId: string): Promise<bigint> {
  const [row] = await tx.$queryRaw<Array<{ change_sequence: bigint }>>`
    UPDATE messenger.conversation
       SET change_sequence = change_sequence + 1
     WHERE id = ${conversationId}::uuid
 RETURNING change_sequence`;
  if (!row) throw new MessengerError('NOT_FOUND');
  return row.change_sequence;
}

/** Announces that the pins of a conversation changed; clients read the list again. */
export async function pinsChanged(tx: Tx, conversationId: string): Promise<void> {
  await tx.conversation.update({
    where: { id: conversationId },
    data: { pinsVersion: { increment: 1 } },
  });
  await outbox(tx, 'pins.changed', conversationId, { conversationId });
}

const pairKeyOf = (a: string, b: string): string => [a, b].sort().join(':');

/** A new private conversation of two people, with its announcement. */
async function createPair(tx: Tx, id: string, a: string, b: string): Promise<void> {
  await tx.conversation.create({
    data: {
      id,
      kind: 'PRIVATE',
      pairKey: pairKeyOf(a, b),
      members: { create: [{ accountId: a }, { accountId: b }] },
    },
  });
  await outbox(tx, 'conversation.created', id, { conversationId: id, members: [a, b] });
}

/** Outbox rows carry ids and counters only, never text (AUDIT_LOGGING.md, SECURITY_MODEL.md). */
export async function outbox(
  tx: Tx,
  type: OutboxType,
  aggregateId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await tx.messengerOutboxEvent.create({
    data: { id: uuidv7(), type, aggregateId, payload: payload as never },
  });
}

async function outboxMany(
  tx: Tx,
  events: Array<{ type: OutboxType; aggregateId: string; payload: Record<string, unknown> }>,
): Promise<void> {
  if (events.length)
    await tx.messengerOutboxEvent.createMany({
      data: events.map((event) => ({ id: uuidv7(), ...event, payload: event.payload as never })),
    });
}

// Milliseconds fit the existing 80-character opaque cursor limit.
function encodeCursor(at: Date, id: string): string {
  return Buffer.from(`${at.getTime()}|${id}`, 'utf8').toString('base64url');
}

function decodeCursor(cursor: string | undefined): { at: Date; id: string } | null {
  if (!cursor) return null;
  const [at, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const date = new Date(at && /^\d{13}$/.test(at) ? Number(at) : (at ?? ''));
  if (Number.isNaN(date.getTime()) || !/^[0-9a-f-]{36}$/.test(id ?? ''))
    throw new MessengerError('VALIDATION_FAILED');
  return { at: date, id: id! };
}
