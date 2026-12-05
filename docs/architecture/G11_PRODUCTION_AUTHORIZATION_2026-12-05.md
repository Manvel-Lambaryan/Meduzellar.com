# G-11 Production — authorization record (2026-12-05)

**Status:** G-11 is open for **Identity registration on the Vercel address** only. The owner authorized it on 2026-12-05. The owner's request was "people register on the vercel.app address, the code goes to their email, and they type it in". The decision was made in a session prompt, with the answer "Yes, start Step 4".

## Scope

| Included | Not included |
| --- | --- |
| Hosting the API as a second Vercel project (`apps/api`, region `fra1`) | Any other Platform slice, worker, or Phase C work |
| Provisioning Identity on the Neon production branch (`br-rough-block-bg8crst9`) | SMS: `SMS_ADAPTER=none` (email-only sign-up, [B-01 record §10](B01_IMPLEMENTATION_RECORD_2026-12-05.md)) |
| Email through Gmail SMTP, bot check through Cloudflare Turnstile, Redis through Upstash (free plans) | Google, GitHub and Apple sign-in (G-9) |
| A same-origin `/api` proxy from the web project to the API, carrying a shared secret | An own domain |

## Conditions before people are invited

1. **Terms of Service and Privacy Policy pages.** The registration form asks for consent to them, so they must exist and be approved by the owner.
2. **G-8 retention stays open.** The runtime role cannot delete (no `DELETE` grant). Until retention is decided, the owner handles any deletion request manually.
3. **The owner creates the Vercel project and sets the production environment variables.** No secret is stored in the repository.

## What was done under this authorization

- Ran `db:identity production`. The `mdz_api_identity` role was created on the production branch (`LOGIN NOINHERIT`, connection limit 20). All migrations were applied by `mdz_migrator`. The script checked that the role reaches the 11 `identity` tables with select, insert and update, cannot delete, and reaches no other schema. The pooled credential is stored only in the git-ignored `.local/database/production.env`.
- Code changes for hosting are described in [B-01 record §11](B01_IMPLEMENTATION_RECORD_2026-12-05.md).
