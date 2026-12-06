# DSG-03/04 authentication UI authorization — 2026-12-04

**Authority:** explicit owner directive in the active conversation, 2026-12-04. **Branch:** `dev-Rado`, starting commit `d069e7b`.

## Granted

The owner authorizes a **UI-only** implementation in `apps/web` of:

- **DSG-03 Login** at `/login` and **DSG-04 Registration** at `/register`, following the owner-supplied reference images (Sign In dark/light, Registration light/dark) and the page specifications.
- A shared authentication layout with an animated transition between the two routes: the Meduza illustration travels across the container, the form changes sides, the URL updates without a document reload, and `prefers-reduced-motion` is respected.
- Light and dark themes, persisted across Welcome, `/workspace/choose`, `/login` and `/register`, and responsive desktop, tablet and mobile layouts.
- Functional **Continue as User / Continue as Office** actions on `/workspace/choose` that store a client-side onboarding intent (`USER` or `OFFICE`), open `/login`, and preselect Individual or Organization on `/register`.

## Not granted

- **B-01 Identity** and any backend behavior: accounts, sessions, sign-in, registration, email or phone verification, forgot/reset password, Google, GitHub or Apple sign-in, new API endpoints, schemas or migrations.
- Phase C, production configuration, deployment, push.

## Constraints

- The forms must not simulate authentication. Submission and provider buttons report that sign-in is not yet available. No personal data leaves the browser or is stored.
- The workspace intent is onboarding preference only and never an authorization role or permission.
- Backgrounds: by later owner direction the wave backgrounds (`brand/identity/waves-{desktop,mobile}-{light,dark}.webp`) replace the mockups' mountain scenery on both routes.
- Artwork: the owner supplied the digital Meduza without real transparency; the runtime asset is a reconstructed cut-out (see the brand README). A genuine transparent export should replace it.

## Implementation (2026-12-04)

- `apps/web/src/app/(auth)/`: shared layout `auth-shell.tsx` (kept mounted across both routes), `forms.tsx`, `auth.module.css`, `login/page.tsx`, `register/page.tsx`.
- `apps/web/src/components/theme/theme.tsx`: theme provider and switcher shared with `/workspace/choose`; `apps/web/src/components/workspace-intent.ts`: client-side `USER`/`OFFICE` intent.
- `/workspace/choose`: Continue as User/Office store the intent and open `/login`; the "onboarding unavailable" status was removed.
- Registration validates the `registerAccount` contract in the browser (email, phone as E.164, password of 12 or more characters and at most 128 bytes, consent). Names are shown as optional. Social sign-in buttons, on both pages, report that they are unavailable.
- Refinement (same day, owner references): borderless edge-to-edge layout with no outer frame; the Meduza tilts instead of mirroring, because a mirror animates through zero width and the image vanished mid-move; the root layout applies the saved theme to `<html>` before first paint, and Welcome, workspace choice and both auth pages read it, so none flashes the OS theme.
- Phone number: restored after it had been removed only because a later reference omitted it, then made required by the 2026-12-05 owner decision below.

## Phone number decision (resolved 2026-12-05)

The owner made phone part of the registration contract ([MA-DEC-016](DECISION_REGISTER_HY.md)): required, with international country code, E.164 format, unique across personal identities, and verified before full platform access, including for future Google, GitHub and Apple flows. SMS provider selection stays deferred to the authorized backend phase (EV-13). The [field contract](P0_API_FIELD_CONTRACTS_HY.md), route catalog, events, traceability and the Registration specification were updated to match.

The UI marks the phone required and validates the selected country code plus national number as E.164 in the browser. Uniqueness and verification are server rules for B-01 and are not implemented; the form still sends nothing.

### International phone selector (2026-12-05)

- **Dependency (owner-approved 2026-12-05):** `libphonenumber-js` **1.13.18**, pinned exactly in `apps/web` only, MIT licence, no transitive dependencies. It carries Google's libphonenumber numbering metadata (`/max` set). The approval covers this browser validation only; it is not a Platform package pin, and B-01 must validate server-side with its own pinned metadata. Updating the metadata means bumping this pin.
- **Picker:** every country and territory in the metadata (245+), each with flag, English name (`Intl.DisplayNames`) and dialing code; search by name, ISO code or dialing code; Armenia (+374) is the default. It follows the WAI-ARIA combobox pattern: the trigger announces the selected country, Arrow, Page, Enter, Escape and Tab keys work, and pointer or touch outside closes it. axe reports no WCAG 2.2 A/AA violations with the picker open, light and dark, desktop and mobile.
- **Validation:** per country, with the national prefix handled from the metadata (Armenian `091…` becomes `+37491…`, the Italian leading 0 is kept). A number typed with `+` or belonging to another country that shares the dialing code (+1, +7, +44…) moves the selection to that country on blur. The form submits the ISO country code; the E.164 value is derived from it.
- **Bundle:** the metadata (≈200 KB, uncompressed) loads only with `/register`, not with `/login`.

The backend preparation plan (contract gaps, provider setup, Google Cloud Console steps) is in [AUTH_READINESS_PLAN_2026-12-05.md](AUTH_READINESS_PLAN_2026-12-05.md); it is a plan, not an authorization.

## Visual regression testing blocker

`pnpm --filter @meduzellar/web test:e2e` includes `e2e/visual.spec.ts`, which compares screenshots with baselines in `e2e/__screenshots__/` committed in `23f4362` from another workstation.

- **Environment:** on the macOS 13 machine used here, Playwright cannot install its bundled Chromium (`Playwright does not support chromium on mac13`). All suites were run against the installed Google Chrome through a temporary config with `channel: 'chrome'`.
- **Run on 2026-12-05** with `--update-snapshots=none`, so no baseline was written or changed: 1 passed, 19 failed.
  - Platform rendering differences on pages this work did not change visually: Coming Soon (0.02 desktop, 0.04 mobile), Welcome (0.03–0.05) and 404 mobile (0.02), all above the 0.01 tolerance.
  - Intended change: `/workspace/choose` (0.12–0.25) because the owner-approved wave backgrounds (`3ed33fb`, `d069e7b`) replaced the city artwork after the baselines were taken.
  - Missing baselines: `/login` and `/register`, light and dark, desktop and mobile (8 tests).
- **Action:** on the workstation that produced the existing baselines, review the pages, run `pnpm --filter @meduzellar/web test:e2e:update`, inspect the diffs, and commit the updated `workspace-*` and new `login-*` and `register-*` baselines. Existing baselines were not deleted, overwritten or loosened here.
- **Owner decision 2026-12-05:** Option 1. Baselines are not regenerated, overwritten, deleted or modified on the macOS 13 machine; `visual.spec.ts` and its 0.01 threshold stay unchanged. Regeneration is deferred to a compatible, standardized environment (the original Windows workstation or a platform-pinned CI runner). Running `test:e2e:update` here on 2026-12-05 failed at browser launch (`Executable doesn't exist … chrome-headless-shell-mac-x64`) and wrote nothing. The blocker is recorded in `apps/web/README.md`.

## Remaining artwork artifacts

The supplied digital Meduza image (`docs/design/pages/03-login/meduza-digital-source.webp`, a lossless WebP of the supplied PNG) has no alpha channel; the checkerboard is part of the image. The runtime cut-out `apps/web/public/brand/auth/meduza-digital.webp` was reconstructed: the checkerboard was removed using a fitted grid and local gray levels, and highlight cores enclosed by the body were refilled. Where the white rim highlight touches a white checker cell the source pixels are identical, so a few small dark notches remain along the bell rim and in the central oral arm, visible on dark backgrounds. A genuine transparent export of the original artwork is required to remove them; replacing the file at the same path is enough.
