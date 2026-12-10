# Home Page prototype (`/home`) — MA-DEC-023

**Status:** OWNER_APPROVED 2026-12-09, development only. Production, commit, push and deploy need separate owner authorization.

**Changes:** [MA-DEC-021](DECISION_REGISTER_HY.md) said `/chat` is the destination after sign-in. From 2026-12-09 that destination is `/home`. The rest of MA-DEC-021 (Chat UI preview, retention planning) is unchanged.

**Fix (2026-12-10):** the sign-in destination did not follow this decision. After a password sign-in or a provider link, an ACTIVE account went to `/` (Coming Soon) in a production build, and `/marketplace` in development (`activeDestination` in `apps/web/src/components/professional-profile.ts`). After activation, the redirects to `/home` and `/onboarding` raced. Now:

- Sign-in goes to `/home`. Two cases resume first: an open User/Office question goes to `/account/complete`, and professional onboarding that was started and not finished goes to `/onboarding` (B-03a).
- The visit that activates a new Individual account goes to `/onboarding`, with the choice made on sign-up (B-03a). Every other account goes to `/home`.
- Finishing or skipping onboarding is unchanged (B-03a).

## Decision

- After registration and email verification, and after a password or provider sign-in, an ACTIVE account with no requirements left goes to `/home`. Before that, it goes to `/account/complete`, which sends it on to `/home` (`apps/web/src/app/(auth)/complete-account.tsx`).
- `/home` uses the same server-side guard as `/chat`.
  - The Identity API judges the session (`GET /api/v1/auth/account`).
  - Signed out → `/login`.
  - Requirements left → `/account/complete`.
  - Identity API unavailable → an error page (fail closed).
  - On Vercel production → 404, like `/chat` (`apps/web/src/server/chat-preview.ts`).
- Communication and Messages on `/home` open `/chat`. Home in the Chat rail opens `/home`.

## Prototype status

The current Home Page is a **visual prototype**, not a production interface.

- The interface is the supplied animation `apps/web/public/videos/home-animation.mp4` (1920×1080, 17 s, H.264).
- Messages and Communication are transparent links placed over the buttons drawn in the video. Every other control drawn in the video does nothing: Home, Marketplace, Jobs and Recruitment, Calls and Meetings, AI Assistant, Search, Notifications, Theme, Profile and the floating assistant.
- A production Home Page needs a real HTML and CSS interface, decided separately (audit finding F-02).

## Playback rules

- **Once per browser session.** The animation plays muted, inline and without controls. A `sessionStorage` flag that holds no account data marks it as played, and the flag is cleared on sign-out. Later visits in the same browser session show the final frame at once.
- **Final-frame poster.** `apps/web/public/videos/home-final.webp` is the poster. It is shown before playback and whenever the video cannot play: network error, unsupported codec, refused autoplay or reduced motion. The page is never blank.

## Evidence

[Full technical audit 2026-12-09](../audits/MEDUZELLAR_FULL_TECHNICAL_AUDIT_HY.md), findings F-01, F-02, F-05, F-06, and its remediation status section.

## Update 2026-12-10: real navigation bar (development only)

The picture's own header is cropped away; `/home` has a real HTML navigation bar: logo, Home, Marketplace, Jobs & Recruitment, Messages, Calls & Meetings, AI Assistant, search, notifications, light/dark switch and the account menu (Profile, Settings, Sign out). Links go only to pages that exist (`/marketplace`, `/chat`, `/chat/meduzellar-ai`); Jobs, Calls, search, notifications, Profile and Settings say they are not available yet. The five cards under the picture and the floating assistant are clickable areas over the drawn cards, with the same rule. Still a development-only prototype.
