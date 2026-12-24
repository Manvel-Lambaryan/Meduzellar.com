# Settings: guard and live cards (2026-12-16)

Owner request of 2026-12-16 (implementation takeover): connect existing frontend features to the real backend where the backend already exists, and show everything else as unavailable rather than as fake success. No new product scope, schema, dependency or service.

## What changed

- `/settings` now has a server layout with the same guard as `/chat` and `/home` (`CHAT_PREVIEW_DISABLED`, ACTIVE session, `/login` and `/account/complete` redirects). Before, the page rendered for signed-out visitors.
- Three Personal cards read and change real data through APIs that already exist. They are marked **Live**:

| Card | Page | API | Notes |
| --- | --- | --- | --- |
| Account overview | Account Management | `GET /auth/account`, `GET /auth/account/profile` | Read only. Email and phone values are not sent to the browser; only their verification states |
| Messenger privacy | Privacy & Security | `GET /messenger/profile`, `PATCH /messenger/settings` | MA-DEC-037 settings: findable, online, last seen, typing, read receipts. A refused save is reported and the switch stays as the server has it |
| Active sessions | Devices & Sessions | `GET /auth/sessions`, `DELETE /auth/sessions/:id` | The server lists and revokes only the caller's own sessions; the current session is not offered |

- The preview cards these replaced (status badges, an empty session table, select boxes with Contacts/Everyone/Nobody for settings the server keeps as on/off) were removed so the page does not show two answers to one question.

## What stays a preview

Every other Personal control and the whole Office view keep the existing "Preview mode · Changes reset on reload" banner. They have no backend: a settings store, workspaces, members, billing, integrations, notification delivery, 2FA, passkeys, data export and account deletion are not authorized domains. Building them needs separate owner decisions.

## Verification

`apps/web/e2e/settings.spec.ts` (guard, the three live cards, a refused save). The endpoints themselves are covered by `apps/api` integration tests.
