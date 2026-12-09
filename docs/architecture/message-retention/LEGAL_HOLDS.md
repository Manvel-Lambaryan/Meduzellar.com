# Evidence preservation and legal holds

**Status:** PLANNING_ONLY (2026-12-07).

## 1. Reported-message evidence

- Trigger: a participant reports one or more messages they can see (`POST /api/v1/reports`, existing Messenger contract CT-FR-10).
- Captured: the reported messages, sender ids, timestamps, conversation id and kind, and a bounded context window from the reporter's own visible history (proposed: 5 before and 5 after). Attachments of reported messages are copied as encrypted evidence objects.
- Not captured: the rest of the conversation, other conversations, the reported person's other activity.
- Each EvidenceItem gets `expiresAt` from [RETENTION_POLICY.md](RETENTION_POLICY.md) C5 at creation.
- The reported person is informed of a moderation decision affecting them (statement of reasons) without revealing the reporter.

## 2. Legal holds

A legal hold suspends deletion of **named items** for a **limited time** because of a specific legal reason.

| Field                      | Rule                                                                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Legal basis                | Required: the law, order or claim, with reference. "Investigation" alone is not enough                                                          |
| Scope                      | Required: specific evidence items or a specific conversation and time range. No account-wide or platform-wide holds                             |
| Requested by / approved by | Two different people: legal/compliance officer requests; a second authorized person approves                                                    |
| Expiry                     | Required. Maximum 180 days per approval (proposed); renewal needs a new justification and approval                                              |
| Content outside evidence   | A hold on operational messages copies the named items into evidence storage and stops their purge; it never opens the conversation to reviewers |

Lifecycle: `REQUESTED → APPROVED (active) → RELEASED | EXPIRED`. On release or expiry, held items return to their normal expiry, which may mean immediate deletion.

## 2a. Interaction with deletion and backups

Holds follow [ARCHITECTURE.md](ARCHITECTURE.md) §6: a hold preserves only items that still exist when it is approved (R3); it never blocks a user's deletion in the product, because preservation happens in the evidence copy (R1); and it never extends backups or triggers a backup restore (R5).

## 3. Lawful-access requests

- Received and assessed by counsel; only valid, specific requests from competent authorities under applicable law.
- Disclosure is limited to the minimum responsive data and recorded (request, basis, scope, what was disclosed, approvers).
- Users are notified when the law allows.
- A periodic transparency report publishes aggregate counts (planned).

## 4. What is never done

- No hold without an expiry.
- No secret preservation of a user's whole history.
- No use of evidence for any purpose other than the case (no training, analytics, marketing).
- No access to held items without a case grant ([ACCESS_CONTROL.md](ACCESS_CONTROL.md)).

## 5. Acceptance tests (future)

- A hold without basis, scope, approver or expiry cannot be created.
- The requester cannot approve their own hold.
- Expired holds release automatically and the items expire on schedule.
- Purge skips held items and resumes them on release.
