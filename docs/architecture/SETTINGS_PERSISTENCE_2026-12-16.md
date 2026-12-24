# Personal and Office settings: decision and implementation (MA-DEC-039, MA-DEC-040, 2026-12-16)

**Status:** owner-requested ("Full-Stack Implementation & Completion", 2026-12-16), development
only. Production, Neon roles and production migrations are not authorized. AI and Translation
settings are excluded: their sections keep their existing appearance and save nothing.

## MA-DEC-039: personal settings that are saved

| Setting                                                                 | Owner                                          | Contract                                                                                                                                                                                     |
| ----------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Region, time zone, date and time format, interface language (`en` only) | Identity, `identity.account_preference`        | `GET/PATCH /api/v1/auth/account/preferences`, `If-Match` version, 428 without it, 409 when stale                                                                                             |
| Sign-in alerts (email after a password sign-in)                         | Identity, same row, **off by default**         | Same endpoint, `signInAlerts`                                                                                                                                                                |
| Change password                                                         | Identity                                       | `POST /api/v1/auth/account/password` `{currentPassword, newPassword}`; ends every other session, sends a notice email, audits; 409 `NO_PASSWORD` for accounts that only use Google or GitHub |
| Who can start a chat (`EVERYONE`, `NOBODY`)                             | Messenger, `messenger.profile.allow_new_chats` | `PATCH /api/v1/messenger/settings`; `openPrivate` refuses new chats with 403 `NOT_ACCEPTING_CHATS`; existing chats and chats the person starts still work                                    |
| Who can call (`EVERYONE`, `CONTACTS`, `NOBODY`)                         | Messenger, `messenger.profile.allow_calls`     | Same endpoint; calls refused with 403 `CALLS_NOT_ALLOWED`. `CONTACTS` means the callee has written in that conversation                                                                      |
| Blocked people                                                          | Messenger                                      | `GET /api/v1/messenger/blocks`, unblock with the existing `DELETE`                                                                                                                           |
| Storage used                                                            | Messenger                                      | `GET /api/v1/messenger/storage` (ready media by kind, voice count)                                                                                                                           |
| Help requests                                                           | Support, `support.support_request`             | `GET/POST /api/v1/support/requests`; a person sees only their own; a workspace id is accepted only from a member                                                                             |

Rate limits: `settingsWrite` 60 / 15 min, `passwordChange` 5 / 15 min, `supportWrite` 10 / hour.
All bodies are strict (unknown fields are refused with 400).

Not saved, shown honestly in the interface: payments and billing, account deletion and data export
(need a retention decision), notification kinds other than sign-in alerts (nothing sends them),
interface languages other than English.

## MA-DEC-040: Office workspaces (Organizations domain)

- New schema `organizations` (owner `mdz_owner_organizations`, runtime `mdz_api_organizations`):
  `workspace`, `workspace_member`, `workspace_invitation`, `workspace_audit_event`. No keys to
  other schemas; people are referenced by account id and named through `IdentityAccess`.
- Only an account registered as Office can create a workspace, and only one.
- Roles: OWNER (one), ADMIN, MEMBER. Permissions are checked on the server for every call:
  edit and audit need OWNER or ADMIN; invite policy, member directory policy and role changes
  need OWNER; admins remove members only; nobody removes the owner; a person may leave.
- Invitations are bound to the account that holds the verified address when the invitation is
  made. The answer is the same whether or not such an account exists, so invitations do not
  reveal who has an account. Emails are masked in lists. Invitations expire after 7 days.
- **Tenant isolation:** a non-member gets 404 for every workspace route, including malformed ids.
- Office administrators get no access to members' private messages, sessions or personal
  settings.
- Switched on by `WORKSPACES_ENABLED=1` together with Identity; refused in production.
- Rate limit `workspaceWrite` 120 / hour.

## Data

Additive migrations, applied to `meduzellar_test` and `meduzellar_dev` only:

- `20261216000100_identity_account_preferences`
- `20261216000200_messenger_contact_permissions`
- `20261216000300_organizations_workspaces`
- `20261216000400_support_requests`
- `20261216000500_organizations_invitee_account`
- `20261216000600_identity_sign_in_alerts_opt_in`

Local development needs `mdz_api_organizations` and `mdz_api_support` (created by
`scripts/local-database.mjs`), `MDZ_DATABASE_ORGANIZATIONS_URL`, `MDZ_DATABASE_SUPPORT_URL`,
`WORKSPACES_ENABLED=1`, and `MDZ_DATABASE_API_OWNER_POOLS` large enough for every enabled owner.

## Tests

`apps/api/test/workspaces.integration.test.mjs` (preferences, sign-in alerts, password change,
workspaces, isolation, invitations, roles, audit, support) and the Messenger integration tests
"who may start a chat or call is enforced by the server" and "a person sees the people they
blocked and their own storage use".

## Known limits

- An invitation to an address with no account never resolves; the person must register first and
  be invited again.
- Sign-in alerts cover password sign-in only, not Google or GitHub.
- No billing, no SSO, no domain verification, no member data export.
