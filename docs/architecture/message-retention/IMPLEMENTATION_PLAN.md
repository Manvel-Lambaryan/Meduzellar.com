# Implementation plan

**Status:** PLANNING_ONLY (2026-12-07). Every package below needs its own explicit owner authorization. None is authorized by this document.

## Preconditions (gates)

| Gate                                                                                                           | Needed before                      |
| -------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| G-R1 Legal review of [RETENTION_POLICY.md](RETENTION_POLICY.md) §4 by Armenian (and EU, if applicable) counsel | Any production storage of messages |
| G-R2 Owner decisions: EU users at launch, hosting region, KMS provider, backup provider                        | MR-02                              |
| G-R3 Privacy Policy and Terms updated with every data class and period                                         | Public launch (CT-G04)             |
| G-R4 Messenger backend (B-xx) authorized: conversations, messages, WebSocket                                   | MR-02 onwards                      |
| G-R6 Second approver arranged (internal hire or external, [ACCESS_CONTROL.md](ACCESS_CONTROL.md) §6)           | Any evidence review                |
| G-R5 Trust & Safety case model authorized                                                                      | MR-04                              |

## Work packages

| ID    | Package                                   | Output                                                                                                                                               | Acceptance                                                                     |
| ----- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| MR-01 | Contracts                                 | OpenAPI for delete-for-me, delete-for-everyone, report, export, retention setting; event schemas; error codes                                        | Reviewed against Messenger and Trust & Safety contracts                        |
| MR-02 | Operational storage with field encryption | `messenger` tables (Message, MessageVisibility, ConversationRetentionPolicy) via reviewed SQL migrations (ADR-015), envelope encryption, KMS adapter | No plaintext content in DB dumps; key per message                              |
| MR-03 | Deletion and purge                        | Delete for me / everyone commands, purge job, erasure ledger, restore replay                                                                         | [DELETION_WORKFLOW.md](DELETION_WORKFLOW.md) §6 tests pass                     |
| MR-04 | Evidence and holds                        | `trust_safety` EvidenceItem, Case, LegalHold, EvidenceAccessGrant; evidence KMS key                                                                  | [LEGAL_HOLDS.md](LEGAL_HOLDS.md) §5 tests; no row without `expiresAt`          |
| MR-05 | Audit chain                               | `audit` append-only table, hash chain, checkpoints, verifier                                                                                         | Tamper test detects a modified row                                             |
| MR-06 | Access control                            | Grants, two-person approvals, break-glass, DB role and KMS permission split                                                                          | A reviewer without a grant gets 403; Messenger role cannot read `trust_safety` |
| MR-07 | Export and erasure                        | User export, account erasure orchestration                                                                                                           | Export contains only the requester's data; erasure SLA met                     |
| MR-08 | Logging hardening                         | Redaction rules, content-in-logs test                                                                                                                | Fixture content never appears in logs                                          |
| MR-09 | UI                                        | Delete menus, report flow, export page, auto-delete setting in `/chat`                                                                               | Matches the Chat UI; WCAG 2.2 AA; server decides permissions                   |
| MR-10 | Operations                                | Runbooks: lawful requests, restore with replay, breach response (Armenian and GDPR timelines)                                                        | Drill on synthetic data                                                        |

Suggested order: MR-01 → MR-05 → MR-02 → MR-03 → MR-06 → MR-04 → MR-07 → MR-08 → MR-09 → MR-10. Audit comes first so every later package is recorded from its first commit.

## Open decisions for the owner

1. Delete-for-everyone window (always, or a time limit).
2. Whether to offer an undo window (C4) at all.
3. Proposed periods in [RETENTION_POLICY.md](RETENTION_POLICY.md) §1, after counsel.
4. Context window size for reports.
5. Whether a separate `compliance` owner is required ([ARCHITECTURE.md](ARCHITECTURE.md) §1 alternative).
6. Timing of an E2EE Secure Chat mode and its report design (message franking).
7. Who is the second approver while the company has one person ([ACCESS_CONTROL.md](ACCESS_CONTROL.md) §6).
8. Whether message keys get a separate key store with shorter backups ([ARCHITECTURE.md](ARCHITECTURE.md) §6).

## Schema changes required

None of this can be built on today's database: the `messenger`, `trust_safety` and `audit` schemas exist but have no tables ([ARCHITECTURE.md](ARCHITECTURE.md) §7). MR-02, MR-04 and MR-05 each need new migrations under separate authorization.

## Not in scope

Real-time infrastructure, calls, AI provider integration, production deployment. They have their own packages and gates.
