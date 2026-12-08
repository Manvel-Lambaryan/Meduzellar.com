# Access control

**Status:** PLANNING_ONLY (2026-12-07). Follows MA-DEC-006 (deny by default, per-action resource authorization, current membership recheck).

## 1. Principle

Nobody at Meduzellar — including the company owner, founders, engineers, support and administrators — has standing access to private conversations. Access to message content exists only:

1. for current participants, through the product; and
2. for an assigned reviewer, to the **evidence snapshot** of a specific report, while a case grant is active.

There is no "view conversation as admin" feature, no impersonation that reveals messages, and no database role that can decrypt operational content.

## 2. Roles

| Role                       | Can                                                                                                        | Cannot                                                                                        |
| -------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Participant                | Read and send in conversations they belong to; delete own messages; delete for me; report; export own data | Read after leaving (except their own export); see others' delete-for-me state                 |
| Group owner / admin        | Manage members, settings, auto-delete period; remove messages in their group (moderation tombstone)        | Read messages from before they joined unless the group shares history; access evidence        |
| Channel owner / admin      | Publish, moderate comments                                                                                 | See subscriber identities beyond what the channel's settings disclose                         |
| Trust & Safety reviewer    | Read evidence for cases assigned to them while a grant is active                                           | Open operational conversations; widen evidence without approval; export evidence              |
| Trust & Safety lead        | Approve grants and context expansion; assign cases                                                         | Grant themselves access to a case they approve (two-person rule)                              |
| Legal / compliance officer | Request and approve legal holds; handle lawful-access requests with counsel                                | Read evidence without a grant                                                                 |
| Auditor                    | Read audit metadata                                                                                        | Read any content                                                                              |
| Engineer / operator        | Operate services, read logs and metrics                                                                    | Decrypt content; query `messenger` or `trust_safety` tables in production without break-glass |

## 3. Case-specific evidence access

1. A report creates a Case with the snapshot.
2. A lead assigns a reviewer → `EvidenceAccessGrant` (case, reviewer, purpose, expiry ≤ 14 days proposed).
3. Every read is a server-side check of the grant plus an audit event (who, case, item ids, purpose).
4. Wider context (more messages from the same conversation) needs a new request with justification, approved by a different person, and is still limited to what the reporter could see.
5. Closing the case revokes all grants immediately.

## 4. Break-glass

For incident response only (for example, active data corruption). Requires two named approvers, a ticket, a time box ≤ 4 hours, and still cannot decrypt message content. Every action is audited and reviewed afterwards.

## 5. Enforcement

- Checks happen on the server for every command, query, WebSocket event and job (security invariant). The UI only mirrors them; the Chat preview's `model.ts` permission functions are a presentation copy of these rules.
- Database roles per ADR-014: Messenger's credential cannot read `trust_safety`; Trust & Safety's credential cannot read `messenger`; Audit's application role can insert only.
- KMS: the Messenger service can decrypt operational keys only; the evidence service can decrypt evidence keys only, and only when called with a valid grant id.

## 6. Operating with a single founder

Today Meduzellar has one person who can act for the company. The two-person rules above (grant approval, context expansion, holds, break-glass) **cannot be met internally**, and one person approving their own access is the exact risk they exist to prevent. This plan does not waive them. Until a second authorized person exists:

1. **No internal evidence review.** Reports can be accepted and stored as evidence with expiry, and reporter-side protections work without review (block, mute, leave). Nobody opens evidence.
2. **If review is needed before hiring,** a second approver is engaged from outside under contract and confidentiality: external counsel, a data protection officer service, or a trust-and-safety provider. The founder may review; the outside party approves each grant and receives the audit trail.
3. **Legal holds and lawful requests** are handled with external counsel as the second person.
4. **Break-glass is unavailable;** incidents that would need it are handled by restoring service without decrypting content.
5. **Compensating controls do not replace approval:** audit records and periodic external review of the audit log are required in addition, not instead.
6. Launching reporting and moderation in production (CT-G04) is gated on choosing option 1 or 2, recorded as an owner decision. Any other arrangement would be a security exception, and AGENTS.md has no exception process.
