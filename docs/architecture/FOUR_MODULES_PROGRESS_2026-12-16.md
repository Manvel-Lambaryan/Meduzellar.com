# Four modules: progress and checklist (2026-12-16)

Owner request of 2026-12-16: complete Personal Settings, Office Settings, Media & File Sharing and Messenger. **AI and Translation are excluded** (left unchanged). Branch `feat/messenger-private-completion`, no commit, push, merge, stash or deployment.

Items are ticked only after implementation and an executed check.

## Stage 2: Messenger

- [x] Sample address (`/chat/meduzellar-team`) opens that sample inside the preview folder, labeled; refresh and direct navigation work (`chat-layout.tsx`, `conversation-sidebar.tsx`).
- [x] Back from a sample keeps the preview folder open at `/chat`.
- [x] The preview folder's nested provider uses the app's single live region (`chat-state.tsx`).
- [x] "Preview · groups, channels and AI are samples" label restored.
- [x] `e2e/chat.spec.ts`: 97 passed, 2 skipped (desktop + mobile). Test changes are listed below.

### Test changes (current approved design, not to make tests pass)

| Test | Old expectation | Why it changed |
| --- | --- | --- |
| shows the shell, the preview label and the conversation list | 8 links, 7 samples in the chat list; type filter buttons | The current sidebar lists real chats only and moves samples to the "Meduzellar Preview" folder. The test now opens the folder (7 samples), opens one by address and reloads |
| the chat header opens the other person's real profile | header opens the person card | The header opens conversation information; its "View Profile" opens the same card |
| existing chats and new people are separate | 8 links after clearing | Same sidebar change: 1 real chat |
| phone: list and conversation are separate screens | sample link in the chat list | Uses the real chat from the list, then a sample by address, both with a back action |
| e2e fixtures | messages without `attachments` | The MA-DEC-038 API always returns `attachments` (and `reply.attachment`) |

## Stage 3: Media & File Sharing (MA-DEC-038)

- [x] Decision recorded in the register and in `MESSENGER_MEDIA_2026-12-12.md` (development only; production off without object storage and a scanner).
- [x] Real browser run (`apps/web/scripts/verify-real-stack.mjs`): picture and document sent by A, received by B, still there after reload; download 200 for the member with `no-store`, 404 for an outsider, 401 when signed out; voice message recorded with a fake microphone and received.
- [x] Settings › Data & Storage shows the real usage (`GET messenger/storage`); a kind-name bug found by the real run was fixed.

## Stage 4: Personal Settings (MA-DEC-039)

Contracts and data: `SETTINGS_PERSISTENCE_2026-12-16.md`.

- [x] Backend: preferences (If-Match), password change, sign-in alerts (opt-in), contact permissions enforced in `openPrivate` and calls, blocked list, storage, support requests. Integration: `workspaces.integration` 15/15, two new Messenger tests.
- [x] Live cards: Workspace invitations (Account), Password & sign-in alerts, Who can reach me, Blocked people (Privacy & Security), Region & formatting (Language & Region), Messenger storage (Data & Storage), Support requests (Help & Support).
- [x] Chat shows "This person isn’t accepting new chats." and calls show "This person doesn’t accept calls from you right now."
- [x] AI & Translation section unchanged.
- [ ] Regional formatting is saved and shown in its example, but not yet applied to every timestamp in the app.
- Not implemented on purpose (need decisions): payments, account deletion and data export, notification kinds other than sign-in alerts, languages other than English, two-factor and passkeys.

## Stage 5: Office Settings (MA-DEC-040)

- [x] Organizations domain (`organizations` schema, roles OWNER/ADMIN/MEMBER, invitations bound to an account, audit) with tenant isolation (404 for non-members).
- [x] Live cards: Workspace (create, details, switcher), Members (roles, remove, leave), Invitations (invite, cancel), Invitation & directory policy (owner only), Audit trail.
- [x] Real browser run: owner creates, invites, member accepts, member refused to edit (403) and to invite, owner restricts the directory, Office B gets 404 on every Office A route, Individual refused (403).
- Preview only, unchanged: Teams, Roles matrix, Security & Compliance, Verification, Recruitment, Communication, Meetings, Notifications, Commerce, Billing, Capacity, Integrations, AI & Translation.

## Stage 6–8: verification

| Check | Result |
| --- | --- |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck` | passed |
| `pnpm test` (jest + node) | 233 + 7 passed |
| `prisma validate` | valid |
| `test:integration` / `:profile` / `:marketplace` / `:workspaces` | 133 / 10 / 15 / 15 passed |
| `e2e/settings.spec.ts` | 24 passed (desktop + mobile) |
| Real stack, `verify-real-stack.mjs` | 27/27 passed (Chrome, separate contexts on one computer) |

### Test changes in this stage

| Test | Change | Why |
| --- | --- | --- |
| `e2e/settings.spec.ts` `beforeEach` | Unanswered Messenger, Organizations, Support and preference routes answer 404 | New cards on the same pages call these routes; 404 is the API's answer when the feature is off |
| `e2e/settings.spec.ts` | 7 tests added | Password change, mismatch, preferences with If-Match and 409, contact permissions and unblock, support request, Office member and owner |
| `messenger.integration.test.mjs` | 2 tests added | Contact permissions enforcement, blocked list and storage |
