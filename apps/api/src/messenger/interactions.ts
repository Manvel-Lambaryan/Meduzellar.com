import { uuidv7 } from '../identity/crypto.js';
import type { Principal } from '../identity/access.js';
import type { Tx } from './store.js';
import { MessengerError } from './errors.js';
import {
  type ConversationView,
  draftId,
  type MessageView,
  type MessengerService,
  nextChange,
  outbox,
  pinsChanged,
  reactionId,
} from './messenger.service.js';
import { readPostContent } from './post-reference.js';
import { lockObjects } from './media-objects.js';

/** Messages pinned in one conversation, and conversations pinned in one person's list. */
export const pinLimits = { messages: 50, conversations: 20 };

/** How much one search request may decrypt, and how many results it returns. */
export const searchLimits = { batch: 250, scan: 2000, results: 20 };

const changesPage = 100;
const hiddenPage = 1000;
/** A transaction may commit this long after its `now()`; the next read looks back as far. */
const commitSlackMs = 10_000;

/**
 * Gives a forwarded message the original's files without copying them. The files' row locks
 * decide against a deletion of the original at the same moment: either the new attachment is
 * there first and the file stays, or the file is over and nothing is forwarded.
 */
async function shareAttachments(
  tx: Tx,
  sourceId: string,
  target: { messageId: string; conversationId: string; sequence: bigint },
): Promise<void> {
  const before = await tx.attachment.findMany({ where: { messageId: sourceId } });
  const objects = await lockObjects(
    tx,
    before.map((row) => row.objectId),
  );
  const source = await tx.attachment.findMany({
    where: { messageId: sourceId },
    orderBy: { position: 'asc' },
  });
  if (!source.length || objects.some((row) => row.state !== 'READY'))
    throw new MessengerError('STATE_CONFLICT', 'DELETED');
  await tx.attachment.createMany({
    data: source.map(({ objectId, kind, position }) => ({
      id: uuidv7(),
      ...target,
      objectId,
      kind,
      position,
    })),
  });
}

export type ForwardResult =
  | { conversationId: string; ok: true; messages: MessageView[] }
  | { conversationId: string; ok: false; reason: string };

/** How search compares text: NFC, case-insensitive, any run of spaces is one space. */
export const searchable = (text: string) =>
  text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ');

/**
 * What people do with messages and conversations beyond sending (MA-DEC-037): reactions, pins,
 * forwarding, search, catching up on changes, preferences and drafts. Same rules as
 * MessengerService: authorize against the database first, write the outbox event in the same
 * transaction, never store or announce text outside the sealed columns.
 */
export class MessageInteractions {
  constructor(private readonly messenger: MessengerService) {}

  private get store() {
    return this.messenger.store;
  }

  // ─── reactions ─────────────────────────────────────────────────────────────

  /** Sets, replaces (`emoji`) or removes (`null`) the caller's one reaction. Idempotent. */
  async react(
    principal: Principal,
    messageId: string,
    emoji: string | null,
  ): Promise<{ message: MessageView }> {
    await this.messenger.limits.consume('reaction', principal.accountId);
    const { message, peer } = await this.messenger.visibleMessage(principal, messageId);
    if (message.state !== 'VISIBLE') throw new MessengerError('STATE_CONFLICT', 'DELETED');
    if (message.kind === 'CALL') throw new MessengerError('STATE_CONFLICT', 'NOT_REACTABLE');
    const key = { messageId_accountId: { messageId, accountId: principal.accountId } };
    const sealedId = reactionId(messageId, principal.accountId);
    const updated = await this.store.tx(async (tx) => {
      // Taking a reaction back stays possible after a block; adding one does not.
      if (emoji !== null)
        await this.messenger.refuseIfClosed(tx, principal.accountId, peer.accountId);
      // First the conversation's row lock: two tabs reacting at once take turns here.
      const changeSequence = await nextChange(tx, message.conversationId);
      const current = await tx.messageReaction.findUnique({ where: key });
      const before = current ? this.messenger.content.open(sealedId, 1, current) : null;
      if (before === emoji) return null;
      const changed = await tx.message.updateMany({
        where: { id: messageId, state: 'VISIBLE' },
        data: { reactionVersion: { increment: 1 }, changeSequence },
      });
      if (changed.count !== 1) throw new MessengerError('STATE_CONFLICT', 'DELETED');
      if (emoji === null) await tx.messageReaction.delete({ where: key });
      else {
        const sealed = this.messenger.content.seal(sealedId, 1, emoji);
        await tx.messageReaction.upsert({
          where: key,
          create: { messageId, accountId: principal.accountId, ...sealed },
          update: { ...sealed, createdAt: new Date() },
        });
      }
      await outbox(tx, 'reaction.changed', messageId, {
        conversationId: message.conversationId,
        messageId,
      });
      return tx.message.findUniqueOrThrow({ where: { id: messageId } });
    });
    return { message: await this.messenger.oneView(updated ?? message, principal.accountId) };
  }

  // ─── pinned messages ───────────────────────────────────────────────────────

  /** Pins or unpins a message for both members. Idempotent. */
  async pin(principal: Principal, messageId: string, pinned: boolean): Promise<void> {
    await this.messenger.limits.consume('change', principal.accountId);
    const { message, peer } = await this.messenger.visibleMessage(principal, messageId);
    const conversationId = message.conversationId;
    if (pinned && message.state !== 'VISIBLE')
      throw new MessengerError('STATE_CONFLICT', 'DELETED');
    if (pinned && message.kind === 'CALL')
      throw new MessengerError('STATE_CONFLICT', 'NOT_PINNABLE');
    await this.store.tx(async (tx) => {
      if (pinned) await this.messenger.refuseIfClosed(tx, principal.accountId, peer.accountId);
      // The conversation's row lock: the limit holds when both people pin at once, and a
      // deletion that got here first is seen.
      await tx.$queryRaw`
        SELECT id FROM messenger.conversation WHERE id = ${conversationId}::uuid FOR UPDATE`;
      const key = { conversationId_messageId: { conversationId, messageId } };
      const existing = await tx.pinnedMessage.findUnique({ where: key });
      if (Boolean(existing) === pinned) return;
      if (!pinned) await tx.pinnedMessage.delete({ where: key });
      else {
        const current = await tx.message.findUniqueOrThrow({
          where: { id: messageId },
          select: { state: true },
        });
        if (current.state !== 'VISIBLE') throw new MessengerError('STATE_CONFLICT', 'DELETED');
        if ((await tx.pinnedMessage.count({ where: { conversationId } })) >= pinLimits.messages)
          throw new MessengerError('STATE_CONFLICT', 'PIN_LIMIT');
        await tx.pinnedMessage.create({
          data: { conversationId, messageId, pinnedByAccountId: principal.accountId },
        });
      }
      await pinsChanged(tx, conversationId);
    });
  }

  /** The pinned messages this member can see, newest message first. */
  async pins(
    principal: Principal,
    conversationId: string,
  ): Promise<{
    items: Array<{ message: MessageView; pinnedByMe: boolean; pinnedAt: string }>;
    version: number;
  }> {
    const { member, conversation } = await this.messenger.requireMember(
      principal.accountId,
      conversationId,
    );
    const rows = await this.store.read((client) =>
      client.pinnedMessage.findMany({
        where: {
          conversationId,
          message: {
            state: 'VISIBLE',
            sequence: { gt: member.clearedSequence },
            hiddenFor: { none: { accountId: principal.accountId } },
          },
        },
        include: { message: true },
        orderBy: { message: { sequence: 'desc' } },
        take: pinLimits.messages,
      }),
    );
    const views = await this.messenger.messageViews(
      rows.map((row) => row.message),
      principal.accountId,
    );
    return {
      items: rows.map((row, index) => ({
        message: views[index]!,
        pinnedByMe: row.pinnedByAccountId === principal.accountId,
        pinnedAt: row.pinnedAt.toISOString(),
      })),
      version: conversation.pinsVersion,
    };
  }

  // ─── forwarding ────────────────────────────────────────────────────────────

  /**
   * Copies text, voice and media messages into other conversations of the caller. Every message must be
   * visible to the caller, or nothing is sent. The copies say only that they were forwarded:
   * not by whom they were written, nor where. Each conversation succeeds or fails by itself,
   * and a retry with the same clientMessageIds sends nothing twice.
   */
  async forward(
    principal: Principal,
    input: {
      messages: Array<{ messageId: string; clientMessageId: string }>;
      conversationIds: string[];
    },
  ): Promise<{ results: ForwardResult[] }> {
    // Before any lookup, so refused requests count too.
    await this.messenger.limits.consume(
      'forward',
      principal.accountId,
      input.messages.length * input.conversationIds.length,
    );
    const sources = [];
    for (const item of input.messages) {
      const { message } = await this.messenger.visibleMessage(principal, item.messageId);
      if (message.state !== 'VISIBLE') throw new MessengerError('STATE_CONFLICT', 'DELETED');
      const view = await this.messenger.oneView(message, principal.accountId);
      // A call is something that happened here, not something to pass on. A shared post is
      // shared again from the post itself, where Feed decides whether it may be.
      if (
        view.kind === 'call' ||
        view.kind === 'post' ||
        (view.kind === 'text' && view.text === null)
      )
        throw new MessengerError('STATE_CONFLICT', 'NOT_FORWARDABLE');
      sources.push({ ...item, sequence: message.sequence, at: message.createdAt, view });
    }
    // They arrive in the order they were written, whatever order they were picked in.
    sources.sort((a, b) => a.at.getTime() - b.at.getTime() || Number(a.sequence - b.sequence));
    const targets = [];
    for (const conversationId of input.conversationIds)
      targets.push({
        conversationId,
        ...(await this.messenger.requireMember(principal.accountId, conversationId)),
      });

    const results: ForwardResult[] = [];
    for (const { conversationId, peer } of targets) {
      try {
        await this.messenger.requireActive(peer.accountId);
        const messages: MessageView[] = [];
        for (const source of sources) {
          const hash = this.messenger.content.requestHash(
            source.clientMessageId,
            `forward:${source.messageId}`,
          );
          const previous = await this.messenger.findByClientId(
            principal.accountId,
            conversationId,
            source,
          );
          if (previous) {
            messages.push(
              (await this.messenger.replay(previous, hash, principal.accountId)).message,
            );
            continue;
          }
          const forwardHops = Math.min(source.view.forwardHops + 1, 1000);
          if (source.view.kind === 'voice') {
            const sent = await this.messenger.forwardVoice(
              principal,
              { messageId: source.messageId, clientMessageId: source.clientMessageId, hash },
              { conversationId, peerAccountId: peer.accountId, forwardHops },
            );
            messages.push(sent.message);
            continue;
          }
          const id = uuidv7();
          const media = source.view.kind === 'media';
          const sent = await this.messenger.insert(principal, conversationId, peer.accountId, {
            id,
            clientMessageId: source.clientMessageId,
            hash,
            kind: media ? 'MEDIA' : 'TEXT',
            sealed: this.messenger.content.seal(id, 1, source.view.text ?? ''),
            forwardHops,
            ...(media
              ? {
                  inTransaction: (tx: Tx, sequence: bigint) =>
                    shareAttachments(tx, source.messageId, {
                      messageId: id,
                      conversationId,
                      sequence,
                    }),
                }
              : {}),
          });
          messages.push(sent.message);
        }
        results.push({ conversationId, ok: true, messages });
      } catch (error) {
        if (!(error instanceof MessengerError)) throw error;
        results.push({ conversationId, ok: false, reason: error.reason ?? error.code });
      }
    }
    return { results };
  }

  // ─── search ────────────────────────────────────────────────────────────────

  /**
   * Finds text in the caller's own conversations, newest first. Messages are encrypted and no
   * index of their words is stored, so this decrypts and compares, from new to old, at most
   * `searchLimits.scan` messages per request. `nextCursor` continues from there, also when a
   * request found nothing yet. Never logs the query.
   */
  async search(
    principal: Principal,
    input: { q: string; conversationId?: string | undefined; cursor?: string | undefined },
  ): Promise<{ items: MessageView[]; nextCursor: string | null; scanned: number }> {
    await this.messenger.limits.consume('messageSearch', principal.accountId);
    if (input.conversationId)
      await this.messenger.requireMember(principal.accountId, input.conversationId);
    const wanted = searchable(input.q);
    const only = input.conversationId ?? null;
    let cursor = input.cursor ?? 'ffffffff-ffff-ffff-ffff-ffffffffffff';
    let scanned = 0;
    const found: string[] = [];
    let more = true;
    while (more && scanned < searchLimits.scan && found.length < searchLimits.results) {
      // Each conversation contributes at most one batch, read backwards from its index.
      const rows = await this.store.read(
        (client) =>
          client.$queryRaw<
            Array<{
              id: string;
              kind: string;
              revision: number;
              ciphertext: Uint8Array;
              wrapped_key: Uint8Array;
              key_id: string;
            }>
          >`
          SELECT m.id, m.kind, m.revision, m.ciphertext, m.wrapped_key, m.key_id
            FROM messenger.conversation_member me
           CROSS JOIN LATERAL (
             SELECT x.id, x.kind, x.revision, x.ciphertext, x.wrapped_key, x.key_id
               FROM messenger.message x
              WHERE x.conversation_id = me.conversation_id
                AND x.kind IN ('TEXT', 'MEDIA', 'POST') AND x.state = 'VISIBLE'
                AND x.id < ${cursor}::uuid
                AND x.sequence > me.cleared_sequence
                AND NOT EXISTS (SELECT 1 FROM messenger.message_hidden h
                                 WHERE h.message_id = x.id AND h.account_id = me.account_id)
              ORDER BY x.id DESC
              LIMIT ${searchLimits.batch}) m
           WHERE me.account_id = ${principal.accountId}::uuid
             AND (${only}::uuid IS NULL OR me.conversation_id = ${only}::uuid)
           ORDER BY m.id DESC
           LIMIT ${searchLimits.batch}`,
      );
      more = rows.length === searchLimits.batch;
      for (const [index, row] of rows.entries()) {
        scanned += 1;
        cursor = row.id;
        const opened = this.messenger.content.open(row.id, row.revision, {
          ciphertext: row.ciphertext,
          wrappedKey: row.wrapped_key,
          keyId: row.key_id,
        });
        // A shared post is found by what was written with it, not by its stored reference.
        const text = row.kind === 'POST' ? (readPostContent(opened)?.text ?? '') : opened;
        if (!searchable(text).includes(wanted)) continue;
        found.push(row.id);
        if (found.length === searchLimits.results) {
          more = more || index < rows.length - 1;
          break;
        }
      }
      // Other requests get their turn between batches.
      await new Promise((resolve) => setImmediate(resolve));
    }
    // Read again, so a message deleted during the scan is not in the answer.
    const messages = found.length
      ? await this.store.read((client) =>
          client.message.findMany({
            where: { id: { in: found }, state: 'VISIBLE' },
            orderBy: { id: 'desc' },
          }),
        )
      : [];
    return {
      items: await this.messenger.messageViews(messages, principal.accountId),
      nextCursor: more ? cursor : null,
      scanned,
    };
  }

  // ─── catching up ───────────────────────────────────────────────────────────

  /**
   * Edits, deletions, reactions and "delete for me" since a cursor from `history` or the
   * previous call: what a client missed while it was offline. New messages come from history.
   */
  async changes(
    principal: Principal,
    conversationId: string,
    cursor: string,
  ): Promise<{ items: MessageView[]; hiddenIds: string[]; cursor: string; hasMore: boolean }> {
    const { member, conversation } = await this.messenger.requireMember(
      principal.accountId,
      conversationId,
    );
    const [sequence, at, time, id] = cursor.split('.') as [string, string, string?, string?];
    // Keep the first read's watermark across pages. The next scan overlaps it
    // to pick up concurrent commits that sorted behind this walk.
    const watermark = id ? at : String(Date.now());
    const boundary = new Date(Number(time ?? at) - (id ? 0 : commitSlackMs));
    const visible = { none: { accountId: principal.accountId } };
    const [rows, hidden] = await Promise.all([
      this.store.read((client) =>
        client.message.findMany({
          where: {
            conversationId,
            changeSequence: { gt: BigInt(sequence), lte: conversation.changeSequence },
            sequence: { gt: member.clearedSequence },
            hiddenFor: visible,
          },
          orderBy: [{ changeSequence: 'asc' }, { sequence: 'asc' }],
          // One bulk deletion gives up to 100 messages the same number: never split them.
          take: changesPage * 2 + 1,
        }),
      ),
      this.store.read((client) =>
        client.messageHidden.findMany({
          where: {
            accountId: principal.accountId,
            ...(id
              ? {
                  OR: [
                    { hiddenAt: { gt: boundary } },
                    { hiddenAt: boundary, messageId: { gt: id } },
                  ],
                }
              : { hiddenAt: { gte: boundary } }),
            message: { conversationId },
          },
          select: { messageId: true, hiddenAt: true },
          orderBy: [{ hiddenAt: 'asc' }, { messageId: 'asc' }],
          take: hiddenPage + 1,
        }),
      ),
    ]);
    let page = rows;
    const hasMore = rows.length > changesPage * 2;
    if (hasMore) {
      const cut = rows.at(-1)!.changeSequence;
      page = rows.filter((row) => row.changeSequence < cut);
    }
    const reached = hasMore ? page.at(-1)!.changeSequence : conversation.changeSequence;
    const moreHidden = hidden.length > hiddenPage;
    const delivered = hidden.slice(0, hiddenPage);
    const last = delivered.at(-1);
    // Only in-flight cursors need a strict (timestamp, UUID) lower bound.
    const suffix =
      moreHidden || hasMore
        ? last
          ? '.' + last.hiddenAt.getTime() + '.' + last.messageId
          : id
            ? '.' + time + '.' + id
            : ''
        : '';
    return {
      items: await this.messenger.messageViews(page, principal.accountId),
      hiddenIds: delivered.map((row) => row.messageId),
      cursor: `${reached}.${watermark}${suffix}`,
      hasMore: hasMore || moreHidden,
    };
  }

  // ─── preferences and drafts ────────────────────────────────────────────────

  /** Mute, archive, pin in the list, mark unread: the caller's own, on all their devices. */
  async setPreferences(
    principal: Principal,
    conversationId: string,
    input: {
      mute?: 'off' | '8h' | '1w' | 'always' | undefined;
      archived?: boolean | undefined;
      pinned?: boolean | undefined;
      markedUnread?: boolean | undefined;
    },
  ): Promise<ConversationView> {
    await this.messenger.limits.consume('preference', principal.accountId);
    await this.messenger.requireMember(principal.accountId, conversationId);
    const now = Date.now();
    const hour = 3_600_000;
    const key = { conversationId_accountId: { conversationId, accountId: principal.accountId } };
    await this.store.tx(async (tx) => {
      if (input.pinned) {
        const others = await tx.conversationMember.count({
          where: {
            accountId: principal.accountId,
            pinnedAt: { not: null },
            conversationId: { not: conversationId },
          },
        });
        if (others >= pinLimits.conversations)
          throw new MessengerError('STATE_CONFLICT', 'PIN_LIMIT');
      }
      await tx.conversationMember.update({
        where: key,
        data: {
          ...(input.mute !== undefined
            ? {
                mutedUntil:
                  input.mute === 'off'
                    ? null
                    : input.mute === 'always'
                      ? new Date('9999-12-31T00:00:00.000Z')
                      : new Date(now + (input.mute === '8h' ? 8 * hour : 7 * 24 * hour)),
              }
            : {}),
          // A conversation is either archived or pinned: choosing one leaves the other.
          ...(input.archived !== undefined
            ? {
                archivedAt: input.archived ? new Date(now) : null,
                ...(input.archived ? { pinnedAt: null } : {}),
              }
            : {}),
          ...(input.pinned !== undefined
            ? {
                pinnedAt: input.pinned ? new Date(now) : null,
                ...(input.pinned ? { archivedAt: null } : {}),
              }
            : {}),
          ...(input.markedUnread !== undefined ? { markedUnread: input.markedUnread } : {}),
        },
      });
      await outbox(tx, 'conversation.updated', conversationId, {
        conversationId,
        accountId: principal.accountId,
      });
    });
    return this.messenger.conversationFor(principal, conversationId);
  }

  /**
   * "Clear history": the caller no longer sees anything up to the newest message; the other
   * member keeps everything and is told nothing, so this never counts as having read.
   */
  async clear(principal: Principal, conversationId: string): Promise<ConversationView> {
    await this.messenger.limits.consume('preference', principal.accountId);
    await this.messenger.requireMember(principal.accountId, conversationId);
    await this.store.tx(async (tx) => {
      await tx.$executeRaw`
        UPDATE messenger.conversation_member m
           SET cleared_sequence = c.last_sequence,
               delivered_sequence = c.last_sequence,
               read_sequence = c.last_sequence,
               marked_unread = false
          FROM messenger.conversation c
         WHERE c.id = m.conversation_id
           AND m.conversation_id = ${conversationId}::uuid
           AND m.account_id = ${principal.accountId}::uuid`;
      await outbox(tx, 'conversation.updated', conversationId, {
        conversationId,
        accountId: principal.accountId,
      });
    });
    return this.messenger.conversationFor(principal, conversationId);
  }

  /** Keeps the caller's unsent text (sealed) for their other devices; empty text removes it. */
  async saveDraft(
    principal: Principal,
    conversationId: string,
    input: { text: string; replyToMessageId?: string | undefined },
  ): Promise<{ draft: ConversationView['draft'] }> {
    await this.messenger.limits.consume('draft', principal.accountId);
    await this.messenger.requireMember(principal.accountId, conversationId);
    if (input.replyToMessageId)
      await this.messenger.requireReplyable(principal, conversationId, input.replyToMessageId);
    const empty = !input.text.trim() && !input.replyToMessageId;
    const key = { conversationId_accountId: { conversationId, accountId: principal.accountId } };
    const updatedAt = new Date();
    const revision = await this.store.tx(async (tx) => {
      // Two devices saving at once take turns: the later save wins.
      const [row] = await tx.$queryRaw<Array<{ draft_revision: number; stored: boolean }>>`
        SELECT draft_revision, draft_ciphertext IS NOT NULL AS stored
          FROM messenger.conversation_member
         WHERE conversation_id = ${conversationId}::uuid
           AND account_id = ${principal.accountId}::uuid
           FOR UPDATE`;
      if (empty && !row!.stored) return row!.draft_revision;
      const next = row!.draft_revision + 1;
      const sealed = empty
        ? null
        : this.messenger.content.seal(
            draftId(conversationId, principal.accountId),
            next,
            input.text,
          );
      await tx.conversationMember.update({
        where: key,
        data: {
          draftCiphertext: sealed?.ciphertext ?? null,
          draftWrappedKey: sealed?.wrappedKey ?? null,
          draftKeyId: sealed?.keyId ?? null,
          draftRevision: next,
          draftReplyToId: empty ? null : (input.replyToMessageId ?? null),
          draftUpdatedAt: empty ? null : updatedAt,
        },
      });
      await outbox(tx, 'conversation.updated', conversationId, {
        conversationId,
        accountId: principal.accountId,
      });
      return next;
    });
    return {
      draft: empty
        ? null
        : {
            text: input.text,
            replyToMessageId: input.replyToMessageId ?? null,
            revision,
            updatedAt: updatedAt.toISOString(),
          },
    };
  }
}
