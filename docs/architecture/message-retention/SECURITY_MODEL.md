# Security model

**Status:** PLANNING_ONLY (2026-12-07). Applies the AGENTS.md security invariants; nothing here relaxes them.

## 1. Encryption

| Layer                                                   | Requirement                                                                                                                                                                                                                                                  |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| In transit, client ↔ edge                               | TLS 1.2+ (1.3 preferred), HSTS (already set by `apps/web`), secure WebSocket with the same session and Origin checks as REST                                                                                                                                 |
| In transit, service ↔ database / Redis / object storage | TLS with certificate verification; no plaintext hops, including inside the hosting network                                                                                                                                                                   |
| At rest, platform                                       | Provider disk/volume encryption for PostgreSQL, backups and object storage                                                                                                                                                                                   |
| At rest, application                                    | **Envelope encryption per field:** each message body, attachment and evidence snapshot has its own data key (AES-256-GCM), wrapped by a key-encryption key in a managed KMS. The database holds ciphertext plus key id only                                  |
| Key separation                                          | Separate KEKs for operational messages, evidence and exports. A Messenger key can never decrypt evidence and the other way round                                                                                                                             |
| Erasure                                                 | Deleting a message destroys its data key (crypto-shredding). This is immediate in live systems (primary, replicas, caches, object storage). Backups taken earlier still hold the wrapped key until they expire; see [ARCHITECTURE.md](ARCHITECTURE.md) §6 R4 |

KMS choice is an open owner decision (provider evidence, EV register). Until chosen, no content may be stored.

> **2026-12-08, development only ([MA-DEC-022](../MESSENGER_PRIVATE_MVP_AUTHORIZATION_2026-12-08.md)):** private messages in local development and test databases use the same per-message envelope (AES-256-GCM data key, AAD `messageId:revision`) with the key-encryption key taken from configuration (`MESSENGER_KEK`) instead of a KMS. Messenger refuses to start in production and on Vercel, so the rule above still holds for every real environment until a KMS is chosen (blocker MR-B1).

## 2. Logging and telemetry

- Never log message content, attachment names, evidence, export payloads, search queries over messages, or decrypted keys. Log ids, sizes, counts and outcomes only.
- The existing logger redaction (Pino) is extended with a deny-list test: a fixture message body must never appear in any log line in tests.
- Error reporting (Sentry or similar) scrubs request bodies for messaging endpoints.
- Analytics receive no content and no conversation ids that could be joined back to people.

## 3. Repository and environments

- Production conversations are never stored in Git, fixtures, seed files, screenshots or tickets. Development uses invented fixtures only (as `apps/web/src/app/chat/fixtures.ts` does today).
- No plaintext TXT/JSON exports on servers or shared drives. Exports are generated encrypted, delivered via an expiring authenticated link, and deleted after download or 7 days.
- Production data is not copied to development or preview environments, not even anonymized message bodies.

## 4. Backups

- Encrypted with a backup-specific key; access restricted to the database operator role; restore drills on synthetic data.
- Retention 35 days rolling (proposed). Deleted content leaves backups when they rotate; until then it is kept beyond use (never queried, restored only with replay). Crypto-shredding does **not** shorten this for backups that also contain the key ([ARCHITECTURE.md](ARCHITECTURE.md) §6 R4).
- A restore re-applies deletion tombstones and erasure records before the restored data serves traffic (see [DELETION_WORKFLOW.md](DELETION_WORKFLOW.md) §5).

## 5. Threats and controls

| Threat                                                       | Control                                                                                                                                      |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Insider reads private conversations                          | No role can read operational content. Evidence only through case grants with dual approval, audited ([ACCESS_CONTROL.md](ACCESS_CONTROL.md)) |
| Over-broad report abused to harvest a conversation           | Reporter can only report messages they can see; bounded context window; reviewer sees only the snapshot                                      |
| Evidence kept forever "just in case"                         | Mandatory `expiresAt`; nightly job deletes expired evidence; alert on any row past expiry                                                    |
| Audit log tampering                                          | Hash chain, external checkpoints, append-only role ([AUDIT_LOGGING.md](AUDIT_LOGGING.md))                                                    |
| Deleted message resurrected by restore or out-of-order event | Tombstone wins; projections never recreate deleted content (CT-AT-12)                                                                        |
| Compromised application credential                           | ADR-014 owner-scoped DB roles; the Messenger role cannot read `trust_safety` and vice versa; KMS decrypt permissions per service             |
| Leaked export link                                           | Short expiry, single use, bound to the requester's session, audited                                                                          |
| Lawful-access request outside the law                        | Requests handled by counsel; only valid, specific orders; scope limited; recorded; transparency report planned                               |
