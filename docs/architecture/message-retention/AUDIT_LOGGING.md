# Audit logging

**Status:** PLANNING_ONLY (2026-12-07). Owner: Audit (`audit` schema, `packages/shared-platform/audit`), append-only per ADR-013.

## 1. Audited events

| Area          | Events                                                                                                                |
| ------------- | --------------------------------------------------------------------------------------------------------------------- |
| Deletion      | `message.deleted_for_everyone` (ids), `message.purge_batch` (counts, id range), `account.erasure_requested/completed` |
| Retention     | `conversation.retention_changed` (old/new period, actor)                                                              |
| Evidence      | `report.created`, `evidence.captured`, `evidence.expired`, `evidence.deleted`                                         |
| Access        | `evidence.grant_requested/approved/revoked`, `evidence.read` (case, items, purpose), `breakglass.started/ended`       |
| Holds         | `hold.requested/approved/renewed/released/expired`                                                                    |
| Lawful access | `lawful_request.received/answered` (reference, scope)                                                                 |
| Export        | `export.requested/generated/downloaded/expired`                                                                       |

Each event: `id, occurredAt, actorId, actorRole, action, subjectRefs (ids only), reason, correlationId, prevHash, hash`.

## 2. Never in audit

Message text, attachment content or names, evidence content, export contents, phone numbers or emails in clear (use ids), keys, tokens.

## 3. Tamper evidence

- Hash chain: `hash = SHA-256(prevHash || canonical(event))`.
- Checkpoints: every hour (proposed) the latest hash is signed with a dedicated key and written to an external write-once location (object storage with object lock, or a separate account).
- The application role can only `INSERT`; no `UPDATE`/`DELETE` grant exists (ADR-014). Retention deletion of old audit rows runs as a separate role and records a checkpoint before and after.
- A verification job recomputes the chain daily and alerts on any break.

## 4. Access

Auditors and security on incident; reads of the audit log are themselves audited. Users can receive the subset that concerns them on request (for example, who accessed their reported evidence), unless law or an open investigation prevents it.

## 5. Retention

Audit records hold ids only. After account erasure the Identity record linking those ids to a person is deleted, so the remaining entries are pseudonymous ([ARCHITECTURE.md](ARCHITECTURE.md) §6 R8).

Proposed 2 years (C7 in [RETENTION_POLICY.md](RETENTION_POLICY.md)), then deletion or aggregation, subject to legal review.
