# Message Retention and Compliance — planning set

**Status:** PLANNING_ONLY, 2026-12-07. **Authority:** owner directive in the active conversation (architecture, contracts, security requirements and plans only). **Implementation:** NOT_AUTHORIZED. No schema, migration, message store, evidence vault, job or endpoint exists or may be created from these documents without a separate explicit owner authorization.

This directory plans how Meduzellar will store, delete, preserve and account for private communication content once a messaging backend is authorized. It extends, and does not replace, the Messenger architecture ([Custom Telegram master architecture](../../custom-telegram/MEDUZELLAR_CUSTOM_TELEGRAM_MASTER_ARCHITECTURE_HY.md) §6.1 "Privacy and retention", CT-G04) and the [Platform security baseline](../SECURITY_AND_OPERATIONS_HY.md).

## Principles (binding on every document here)

1. **Users own their conversations.** Meduzellar is a custodian, not an owner. There is no "platform owner" or administrator right to read private conversations.
2. **Deletion is real.** Deleted content is not kept indefinitely or secretly. Any continued retention needs a documented legal basis, a defined purpose, restricted access and an expiry date, and is disclosed in the Privacy Policy.
3. **Three separate stores, never mixed:** operational message storage (Messenger), restricted evidence storage (Trust & Safety), and administrative audit metadata (Audit). Audit never holds message content.
4. **Access is case-bound.** Evidence is read only inside an open case, by a person with that case assigned, for a stated reason, under audit, and with dual approval for anything beyond the reported material.
5. **No hidden surveillance.** No silent keyword monitoring, no shadow copies, no content in application logs, analytics or AI training without separate explicit consent and owner authorization.
6. **Retention periods are proposals** until Armenian and EU counsel confirm them ([RETENTION_POLICY.md](RETENTION_POLICY.md) §4).

## Documents

| Document                                         | Answers                                                                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| [ARCHITECTURE.md](ARCHITECTURE.md)               | Module location, data owners, stores, data flows, E2EE compatibility, consistency rules (§6), current database state (§7) |
| [RETENTION_POLICY.md](RETENTION_POLICY.md)       | Data classes, proposed periods, legal basis, legal review                                                                 |
| [SECURITY_MODEL.md](SECURITY_MODEL.md)           | Encryption at rest and in transit, keys, logging, backups, threats                                                        |
| [ACCESS_CONTROL.md](ACCESS_CONTROL.md)           | Roles, permissions, case-specific evidence access, break-glass, single-founder limits (§6)                                |
| [DELETION_WORKFLOW.md](DELETION_WORKFLOW.md)     | Delete for me / for everyone, account erasure, permanent deletion, backups                                                |
| [LEGAL_HOLDS.md](LEGAL_HOLDS.md)                 | Reported-message preservation, time-limited holds, release                                                                |
| [AUDIT_LOGGING.md](AUDIT_LOGGING.md)             | Tamper-evident audit chain, events, what is never logged                                                                  |
| [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) | Phased work packages, gates, acceptance tests, open decisions                                                             |

## Database readiness

The current database cannot hold any of this: the `messenger`, `trust_safety` and `audit` schemas exist but are empty, and Identity's tables cannot be reused ([ARCHITECTURE.md](ARCHITECTURE.md) §7). Implementation requires new reviewed migrations.

## Relationship to the Chat UI

The Chat UI preview at `/chat` ([authorization record](../CHAT_UI_AUTHORIZATION_2026-12-07.md)) uses in-browser development fixtures only. It stores nothing, sends nothing and has no retention behavior. Its delete, report and export controls do not exist yet; they will be built against these documents after authorization.
