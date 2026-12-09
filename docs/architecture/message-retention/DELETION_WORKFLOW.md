# Deletion workflow

**Status:** PLANNING_ONLY (2026-12-07).

## 1. Delete for me

- Effect: the message disappears from the requesting member's views on all their devices. Others are unaffected.
- Storage: `MessageVisibility(messageId, memberId, hiddenAt)`. Content is untouched while other members can still see it.
- When every member has hidden a message, or left the conversation, the message becomes eligible for permanent deletion (§3) at the next purge run.
- Audit: not audited per message (ordinary user action); counts only.

## 2. Delete for everyone

- Who: the sender (within a window to be decided, for example 48 hours, or always), and group admins as moderation.
- Effect: content and attachments are erased for all members; a tombstone ("This message was deleted") stays for ordering.
- Steps, in one Messenger transaction plus outbox:
  1. Authorize the actor against current membership and role.
  2. Set `state = DELETED_FOR_EVERYONE`, `deletedAt`, clear the ciphertext columns.
  3. Destroy the message data key (crypto-shred). Schedule attachment object deletion in Storage.
  4. Emit `message.deleted` (ids only); clients remove the content; search projections drop it.
- Translations and revisions of the message are erased with it.
- If the message is already evidence in an open case or under a hold, the evidence snapshot is not affected: it is a separate copy under the evidence key, with its own expiry. A hold never stops the deletion users see ([ARCHITECTURE.md](ARCHITECTURE.md) §6 R1). The Privacy Policy says that reported content can be kept for the case.

## 3. Permanent deletion (purge)

Applies to: expired auto-delete messages, fully hidden messages, closed conversations past retention, erased accounts.

- A durable job (outbox-driven, idempotent, resumable) purges in bounded batches.
- Purge = ciphertext erased, data key destroyed, attachment objects deleted, tombstone kept only while ordering requires it, then removed with the conversation.
- The job records counts and id ranges in Audit, never content.
- Monitoring: alert when eligible items are older than purge SLA (proposed 24 hours).

## 4. Account erasure

1. User requests deletion (re-authentication required).
2. Identity starts erasure; Messenger receives `account.erasure_requested`.
3. Within 30 days (proposed): the user's messages are erased or replaced by tombstones; their membership rows are removed; their name in others' conversations becomes "Deleted account".
4. Exceptions, each recorded with basis and expiry: open case evidence (C5), legal holds (C6), audit metadata (C7). The user is told that exceptions exist, without case details.
5. Completion is recorded in Audit.

## 5. Backups and restores

- Backups rotate within 35 days (proposed). Backups taken before a deletion still contain the encrypted content and its wrapped key, so deletion from backups completes only at their expiry ([ARCHITECTURE.md](ARCHITECTURE.md) §6 R4). Backups are never queried, and are never restored to recover deleted content for a hold or case (R5).
- Restore procedure: after restoring a snapshot, replay the erasure ledger (message ids and key ids destroyed since the snapshot) before serving traffic. A restore that skips this step is not allowed to go live.

## 6. Acceptance tests (for the future implementation)

- Delete for me hides only for that member, on every device.
- Delete for everyone leaves no content in the database row, search projection, translation table, attachment store or any log.
- An out-of-order or replayed event never restores deleted content.
- A restore followed by replay leaves erased messages unreadable.
- Account erasure completes inside the SLA and records exceptions with expiry.
