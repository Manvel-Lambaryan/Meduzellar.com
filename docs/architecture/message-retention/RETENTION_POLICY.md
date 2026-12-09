# Retention policy — proposal

**Status:** PROPOSED / LEGAL_REVIEW_REQUIRED (2026-12-07). No period below is final. Every period must be confirmed by qualified Armenian counsel and, if EU users are served, EU data-protection counsel, then approved by the owner and reflected in the Privacy Policy before launch (CT-G04).

## 1. Data classes

| Class                        | Examples                                       | Store                  | Proposed default                                                                                                                                                   | Basis to confirm                                                |
| ---------------------------- | ---------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| C1 Message content           | Text, edits, attachments, translations         | `messenger`, `storage` | Kept while the conversation exists, until a participant deletes it for everyone, or the conversation's auto-delete period ends                                     | Contract (providing the service)                                |
| C2 Deleted-for-me            | A member's hidden copy                         | `messenger`            | Hidden immediately for that member. The content stays for others and is erased when the last member deletes it or the conversation ends                            | Contract                                                        |
| C3 Deleted-for-everyone      | Erased message                                 | `messenger`            | Content erased immediately. Tombstone (id, sequence, time, "deleted") kept for ordering while the conversation exists                                              | Contract                                                        |
| C4 Recoverable soft-delete   | Grace window for accidental deletion           | `messenger`            | **None by default.** If adopted later, at most 24 hours, disclosed, and the user can skip it                                                                       | Consent                                                         |
| C5 Reported-message evidence | Snapshot of reported items and bounded context | `trust_safety`         | Case open + 90 days after closure, or appeal end, whichever is later; hard maximum 12 months without a legal hold                                                  | Legitimate interest (safety); legal obligation where it applies |
| C6 Legal hold                | Items named in a hold                          | `trust_safety`         | Until the hold's stated expiry (max 180 days per approval, renewable with new justification)                                                                       | Legal obligation; establishment or defense of legal claims      |
| C7 Audit metadata            | Who did what, when, to which ids               | `audit`                | 2 years, then deleted or aggregated                                                                                                                                | Legitimate interest (security, accountability)                  |
| C8 Operational logs          | Request logs, errors                           | Logging provider       | 30 days; **never contain message content**                                                                                                                         | Legitimate interest (security)                                  |
| C9 Backups                   | Database and object snapshots                  | Backup provider        | 35 days rolling; deleted content stays, encrypted and beyond use, until the backup expires; never restored for holds ([ARCHITECTURE.md](ARCHITECTURE.md) §6 R4–R5) | Legitimate interest (availability)                              |
| C10 Account erasure          | Everything tied to a closed account            | All                    | Content erased within 30 days of the request, except C5–C7 where a documented exception applies                                                                    | Legal obligation (erasure right)                                |

## 2. Rules

- Every stored row of C5 or C6 has a non-null `expiresAt`. A record without expiry is a defect.
- A retention exception is recorded per item with basis, purpose, approver and expiry. "We might need it" is not a basis.
- Shorter wins: a conversation's auto-delete period, a deletion or an erasure request shortens retention for C1–C3. Only C5/C6 can extend it, only for named items.
- The Privacy Policy describes every class, its purpose, period and the user's rights before the feature launches.

## 3. User rights workflows (planned)

| Right                   | Workflow                                                                                                                                                                                                                                                                                                                           |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access / export         | User requests an export of their own messages and attachments (conversations they are part of). Other participants' content is included only where they shared it with the requester. Machine-readable JSON + attachments, delivered through an expiring authenticated download. Target 30 days, aim for automated within 24 hours |
| Rectification           | Edit own message (revision history visible to participants per conversation policy)                                                                                                                                                                                                                                                |
| Erasure                 | Delete own messages, delete account (C10). Evidence and holds explained to the user, without revealing confidential case details                                                                                                                                                                                                   |
| Objection / restriction | Handled through Support with a case and audit                                                                                                                                                                                                                                                                                      |

## 4. Legal review checklist (must be completed before periods are final)

**Armenia**

- Law "On Protection of Personal Data" (2015, ՀՕ-49-Ն): purpose limitation, proportionality, destruction or blocking once the purpose is achieved, data subject rights, cross-border transfer conditions. The EU-supported reform of this law and the 2026–2028 national data-protection strategy were in progress in 2025–2026; confirm the text in force on arlis.am.
- Breach handling: confirm the current obligation to inform the Personal Data Protection Agency (and, per some guidance, the Police) and to publish a statement after a data leak from an electronic system.
- Law "On Cybersecurity" (in force 4 January 2026): confirm whether Meduzellar is in scope and which sub-legislative acts apply.
- Electronic communications and criminal procedure rules: confirm whether an internet messaging service has any traffic-data retention or lawful-access duty. **Assumption until confirmed: none for content.**

**EU (if the service targets or monitors people in the EU)**

- GDPR Art. 3(2) applicability; Art. 5(1)(c), (e) minimization and storage limitation; Art. 6 bases; Arts. 15–21 rights; Art. 17 erasure; Art. 25 privacy by design; Art. 27 EU representative; Art. 30 records; Art. 32 security; Arts. 33–34 breach notification within 72 hours; Chapter V transfers (Armenia has no adequacy decision).
- ePrivacy confidentiality for number-independent interpersonal communications services (applied through the EECC definitions). Confirm the current status of the proposed ePrivacy Regulation.
- Digital Services Act notice-and-action and statement-of-reasons duties if Meduzellar is a hosting service for EU users (relevant to reports and moderation records).

**Not decided here:** whether to serve EU users at launch, where data is hosted, and the processor list. These are owner decisions that change the answers above.

## 5. Sources consulted (2026-12-07, secondary; verify against primary texts)

- Chambers, [Data Protection & Privacy 2025 — Armenia](https://practiceguides.chambers.com/practice-guides/data-protection-privacy-2025/armenia) and [Cybersecurity 2026 — Armenia](https://chambers.com/practice-guides/guides/cybersecurity-2026/armenia/law-and-practice)
- DLA Piper, [Data Protection in Armenia](https://www.dlapiperdataprotection.com/index.html?c=AM&t=law); Council of Europe, [Armenia](https://www.coe.int/web/data-protection/armenia); EU4Armenia, [Support to Data Protection in Armenia](https://eu4armenia.eu/projects/eu-project-page/?id=3007); Armenian legal database [arlis.am](https://arlis.am/en/acts/228265)
- IAPP, [EECC and the application of the ePrivacy Directive to OTTs](https://iapp.org/news/a/new-european-electronic-communications-code-means-the-application-of-the-eprivacy-directive-to-otts); BEREC, [Report on the interplay of the EECC and DMA on NI-ICS](<https://www.berec.europa.eu/files/document_register_store/2021/6/BoR_(21)_85_Report_on_the_interplay_EECC-DMA_on_NI-ICS_-_Clean_(final).pdf>)

None of these is legal advice; they are starting points for counsel.
