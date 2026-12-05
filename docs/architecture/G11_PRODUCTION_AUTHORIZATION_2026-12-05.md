# G-11 Production — authorization record (2026-12-05)

**Status:** G-11 is open for **Identity registration on the Vercel address** only. The owner authorized it on 2026-12-05. The owner's request was "people register on the vercel.app address, the code goes to their email, and they type it in". The decision was made in a session prompt, with the answer "Yes, start Step 4".

## Scope

| Included                                                                                                                                                              | Not included                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Hosting the API in the existing web project as a Vercel Service (`apps/api`, region `fra1`; owner 2026-12-05: "everything on my main Vercel, not a separate backend") | Any other Platform slice, worker, or Phase C work |
| Provisioning Identity on the Neon production branch (`br-rough-block-bg8crst9`)                                                                                       | —                                                 |
| Email through Gmail SMTP, bot check through Cloudflare Turnstile, Redis through Upstash (free plans)                                                                  | Google, GitHub and Apple sign-in (G-9)            |
| Same-origin `/api/v1`, routed to the API by Vercel's edge; SMS through Twilio (owner 2026-12-05), the phone stays optional                                            | An own domain                                     |

## Conditions before people are invited

1. **Terms of Service and Privacy Policy pages.** The registration form asks for consent to them, so they must exist and be approved by the owner.
2. **G-8 retention stays open.** The runtime role cannot delete (no `DELETE` grant). Until retention is decided, the owner handles any deletion request manually.
3. **The owner switches the existing Vercel project to the repository root and sets the production environment variables.** No secret is stored in the repository.

## What was done under this authorization

- Ran `db:identity production`. The `mdz_api_identity` role was created on the production branch (`LOGIN NOINHERIT`, connection limit 20). All migrations were applied by `mdz_migrator`. The script checked that the role reaches the 11 `identity` tables with select, insert and update, cannot delete, and reaches no other schema. The pooled credential is stored only in the git-ignored `.local/database/production.env`.
- Code changes for hosting are described in [B-01 record §11](B01_IMPLEMENTATION_RECORD_2026-12-05.md).
- Later the same day the owner asked for one Vercel project instead of two, and turned SMS on (Twilio). The hosting moved to Vercel Services (same record, §11).
