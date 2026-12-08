# Message Retention and Compliance — architecture

**Status:** PLANNING_ONLY (2026-12-07). Nothing here is implemented.

## 1. Where the module lives

The Platform is a modular monolith with one PostgreSQL database and one schema per logical owner ([ADR-013](../ADR-013-PLATFORM-PHYSICAL-SCHEMA-OWNERSHIP_HY.md), [ADR-014](../ADR-014-PLATFORM-DB-ROLES-AND-CROSS-DOMAIN_ENFORCEMENT_HY.md)). Retention is a **capability split across three existing owners**, not a new owner, so no change to ADR-013's 20 schemas is needed:

| Concern                                                                                                 | Owner / schema                        | Module                                                         | Holds                                                                                                                     |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Operational messages, per-member visibility, tombstones, retention policy per conversation, expiry jobs | Messenger / `messenger`               | `packages/domains/messenger` (sub-area `retention/`)           | Conversation, Participant, Message, MessageRevision, Translation, Receipt, MessageVisibility, ConversationRetentionPolicy |
| Reports, evidence snapshots, cases, legal holds, evidence access grants                                 | Trust & Safety / `trust_safety`       | `packages/shared-platform/trust-safety` (sub-area `evidence/`) | Report, Case, EvidenceItem, EvidenceAccessGrant, LegalHold                                                                |
| Tamper-evident record of every retention, deletion, hold and evidence access action                     | Audit / `audit`                       | `packages/shared-platform/audit`                               | AuditEvent (append-only, hash-chained), AuditCheckpoint                                                                   |
| Ciphertext of attachments and evidence copies                                                           | Storage / `storage`                   | `packages/shared-platform/storage`                             | Private objects with per-object keys; Storage never interprets content                                                    |
| Approvals for evidence access and hold changes                                                          | Admin Operations / `admin_operations` | `packages/shared-platform/admin-operations`                    | ApprovalRequest (two-person rule)                                                                                         |

**Alternative considered:** a dedicated `compliance` owner. Rejected for now: it would add a 21st schema (ADR-013 change) and duplicate Trust & Safety's case model. Revisit if a regulator or counsel requires organizational separation of the evidence function.

Cross-owner access follows ADR-014: no owner reads another schema. Messenger exposes commands (`snapshotForReport`, `applyDeletion`, `purgeExpired`) and Trust & Safety calls them; Audit receives events through the outbox.

## 2. Three stores

```mermaid
flowchart LR
  U[Participants] -->|send / edit / delete| M[(messenger\noperational)]
  U -->|report| T[(trust_safety\nrestricted evidence)]
  M -->|snapshot of reported items only| T
  M -->|events: deleted, expired, purged| A[(audit\nmetadata only)]
  T -->|events: case, hold, access| A
  R[Reviewer with case grant] -->|read via grant| T
  M -.->|attachments| S[(storage\nencrypted objects)]
  T -.->|evidence copies| S
```

| Store                                | Content?                                      | Who can read                                               | Lifetime                                                         |
| ------------------------------------ | --------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------- |
| Operational (`messenger`)            | Yes, encrypted at field level                 | Current participants only, through Messenger authorization | Until deleted or the conversation's retention period ends        |
| Restricted evidence (`trust_safety`) | Only reported items and their minimal context | Assigned case reviewers with an active grant               | Case lifetime + review window, or a legal hold's expiry          |
| Audit metadata (`audit`)             | Never                                         | Auditors, security on incident                             | Proposed 2 years, see [RETENTION_POLICY.md](RETENTION_POLICY.md) |

## 3. Data model sketch (not a schema)

- `Message`: id, conversationId, senderId, sequence, createdAt, `contentCiphertext`, `contentKeyId`, `state` (`VISIBLE`, `DELETED_FOR_EVERYONE`, `EXPIRED`, `PURGED`), `deletedAt`, `purgeAfter`.
- `MessageVisibility`: (messageId, memberId, hiddenAt) — delete-for-me is per member and never touches other members' copies.
- `ConversationRetentionPolicy`: conversationId, mode (`KEEP`, `AUTO_DELETE`), period, setBy, setAt. A shorter period applies to new and existing messages.
- `EvidenceItem`: caseId, sourceMessageId, snapshotCiphertext, evidenceKeyId, capturedAt, reason, `expiresAt` (required, never null), holdId (nullable).
- `LegalHold`: id, caseId, scope, legalBasis, requestedBy, approvedBy, startsAt, `expiresAt` (required), releasedAt.
- `EvidenceAccessGrant`: caseId, reviewerId, purpose, approvedBy, expiresAt, revokedAt.
- `AuditEvent`: id, at, actor, action, subjectRef (ids only), reason, prevHash, hash.

## 4. Flows

- **Send:** command validated and authorized → one transaction writes the message, sequence and outbox event (existing Messenger contract). No content leaves Messenger except to the participants and, when the user asks, the translation provider through the AI Gateway.
- **Report:** the reporter selects messages they can see → Messenger snapshots exactly those messages, plus a bounded context window (proposed: up to 5 messages before and after, only from the reporter's own visible history) → Trust & Safety stores the encrypted snapshot as EvidenceItem with an expiry → audit event.
- **Delete for everyone:** content is cryptographically erased in operational storage (key destroyed, ciphertext cleared), a tombstone stays for ordering. If the message is already evidence in an open case, the evidence copy follows its own expiry; the operational copy is still erased.
- **Expiry job:** a durable job selects messages past `purgeAfter`, erases them in bounded batches, and records counts (not content) in Audit.

## 5. Compatibility with future end-to-end encryption

P0 is Encrypted Cloud Chat (TLS plus encryption at rest, **not** E2EE; CT-DEC-010). If a Secure Chat (E2EE) mode is added later:

| Capability                     | Cloud Chat             | E2EE mode                                                                                                                      |
| ------------------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Server-side retention / expiry | Yes                    | Only of ciphertext and metadata; disappearing messages enforced by clients                                                     |
| Delete for everyone            | Server erasure         | Client-side deletion request; best effort on other devices                                                                     |
| Report evidence                | Server snapshot        | **Only content the reporter's client submits** (message franking recommended so the server can verify the report is authentic) |
| Legal hold of content          | Possible within policy | Not possible for content the server never sees; holds cover metadata only                                                      |
| Server-side AI or translation  | With consent           | Not possible without breaking E2EE; must stay off                                                                              |

Design rule now: keep content behind a Messenger command interface and per-message keys, never let other modules depend on reading plaintext, and keep evidence intake on an explicit report path. That keeps E2EE possible later without redesigning evidence or holds.

## 6. Consistency rules: deletion, evidence, backups and legal holds

These rules resolve the conflicts between cryptographic deletion, preserved evidence, backup retention and legal holds. Every other document in this set follows them.

| #   | Situation                                                                               | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| R1  | A user deletes a message for everyone, and the message is also evidence or under a hold | The **operational** copy is always erased: what users see stays truthful. Preservation exists only as the separate **evidence** copy, encrypted under the evidence key. A hold never blocks a user's deletion in the product                                                                                                                                                                                                                                                                                                                                 |
| R2  | A report and a deletion race                                                            | The snapshot is taken in the same Messenger transaction that reads the visible message. If the message was already deleted, the report records "content unavailable" and nothing is recovered                                                                                                                                                                                                                                                                                                                                                                |
| R3  | A hold is requested after content was deleted                                           | Nothing is recovered. Holds cover only items that still exist (in operational or evidence storage) when the hold is approved                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| R4  | Crypto-shredding and backups                                                            | Destroying a message key makes the content unreadable in **live** systems (primary, replicas, caches, object storage) at once. Backups taken before the deletion still hold the encrypted message **and its wrapped key**, so deletion from backups completes only when those backups expire (proposed ≤ 35 days). Until then the data is kept "beyond use": backups are never queried, only restored under the restore-and-replay procedure ([DELETION_WORKFLOW.md](DELETION_WORKFLOW.md) §5), which erases it again. The Privacy Policy states this window |
| R5  | Backups and legal holds                                                                 | Backups are not an evidence store. A hold never extends backup retention, and backups are never restored to retrieve deleted content for a hold or a case. The only exception is a binding legal order that counsel confirms; it is scoped, recorded, approved by two people and counted in the transparency report                                                                                                                                                                                                                                          |
| R6  | Evidence expiry and holds                                                               | `EvidenceItem.expiresAt` = the later of the case expiry and any active hold's expiry. When the last hold is released, the normal expiry applies again, possibly at once                                                                                                                                                                                                                                                                                                                                                                                      |
| R7  | Account erasure and evidence or holds                                                   | Erasure removes everything except named evidence items in open cases or under holds, each with a recorded basis (GDPR Art. 17(3)(e) where it applies) and expiry. When those expire, the items are deleted                                                                                                                                                                                                                                                                                                                                                   |
| R8  | Audit and erasure                                                                       | Audit holds ids only. After erasure the Identity record that links ids to a person is gone, so audit entries become pseudonymous and are kept for their own period (C7)                                                                                                                                                                                                                                                                                                                                                                                      |

Why not store message keys outside the database backups, so shredding also covers backups at once? Losing that separate key store would make every message unreadable, and backing it up recreates the same window. A key store with its own short backup retention (for example 7 days) is a possible later improvement. It needs a KMS decision (G-R2) and a recovery test.

## 7. Current database state (verified 2026-12-07)

Read from `apps/api/prisma/schema.prisma` and `apps/api/prisma/migrations/`:

- Migration `20261202000100_owner_namespaces` creates the empty schemas `messenger`, `trust_safety`, `audit`, `storage` and `admin_operations`, each owned by its NOLOGIN owner role (ADR-013/014). It creates **no tables** in them.
- Tables exist only in `identity` (11, from `20261205000100_identity_foundation`) and for the early-access waitlist (1). `identity.security_event` and `identity.outbox_event` are Identity's own and cannot serve as the Platform audit log or the Messenger outbox: ADR-014 forbids writing another owner's tables.
- **Conclusion:** the current database contracts cannot support this architecture without schema changes. Every store in §2 needs new tables in `messenger`, `trust_safety`, `audit` (and `storage` for objects), created through reviewed SQL migrations (ADR-015) under a separate authorization. What already exists and can be reused: the per-owner schemas and owner roles, the migration and shadow-database process, and the outbox pattern (as a design, not the Identity table).
