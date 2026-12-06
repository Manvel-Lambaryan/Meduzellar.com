# Complete your account — page specification

- **Page ID:** DSG-28
- **Status:** IMPLEMENTED for development under the B-01 grant ([authorization](../../../architecture/B01_AUTHORIZATION_RECORD_2026-12-05.md), [implementation record](../../../architecture/B01_IMPLEMENTATION_RECORD_2026-12-05.md)); visual references MISSING_REFERENCE (4/4), so there is no visual baseline. Derived decisions: one native input drawn as six cells; the ready state offers Sign out only, because no workspace exists yet.
- **Priority:** P0
- **Responsible domain:** Shared Platform / Identity
- **Route:** `/account/complete` (`noindex`).
- **Proposed implementation package:** `apps/web`, inside the `(auth)` route group so it shares the authentication shell.
- **Decisions:** [MA-DEC-016](../../../architecture/DECISION_REGISTER_HY.md) (phone), [MA-DEC-017](../../../architecture/DECISION_REGISTER_HY.md) (social authentication), [MA-DEC-018](../../../architecture/DECISION_REGISTER_HY.md) (codes), [MA-DEC-019](../../../architecture/DECISION_REGISTER_HY.md) (temporary email-code activation).

## Purpose and contractual boundary

Bring any `PENDING` account to `ACTIVE`: collect the missing required information, record consent, and verify email and phone. Social sign-up users land here after `completeOAuthSignIn` returns `completion_required`. Email/password users land here after `registerAccount` to enter their codes. The page shows only the steps that `getAccountStatus.requirements` lists, in this order:

1. **Details** (`phone` and/or `consent` missing): the international phone picker from DSG-04, the account type choice (onboarding preference only), optional first and last name, and the Terms of Service and Privacy Policy checkbox. Submits `completeAccount`.
2. **Email code** (`email_verification`): six single-digit inputs that behave as one field, paste of the whole code, `Resend code` with a visible countdown. Submits `verifyEmail`; resend calls `resendEmailVerification`. Not skipped for Google sign-up since MA-DEC-019, whatever the provider asserted. Password sign-up sends the code at registration; Google sign-up sends it when the details step is submitted and the person reaches this step without a valid code (send limits and the 60 s cooldown apply). The email carries the code in the subject, preview and body, with no links: the code is entered here.
3. **Phone code** (`phone_verification`, listed only while SMS is on (`SMS_ADAPTER=twilio`); under MA-DEC-019 activation needs Details and Email only, and the final screen says only the email is verified unless `phoneVerified` is true): the same code control; `Send code` calls `startPhoneVerification`, then `verifyPhone`. Shows the masked number (for example `+374 •• ••• 567`) and a `Change number` action that returns to step 1.

When `requirements` is empty the page continues to the stored `returnPath` (default: the workspace choice or home). The page never shows the email or phone in full in errors, never reveals whether another account uses a number, and offers `Sign out` on every step.

Follow [the master visual protocol](../../DESIGN_MASTER.md), [design tokens](../../DESIGN_TOKENS.md), the [registry](../../PAGE_REGISTRY.md), [Platform architecture](../../../01-ARCHITECTURE.md), and [field contracts](../../../architecture/P0_API_FIELD_CONTRACTS_HY.md). Server-side authorization, input validation and the approved contracts govern behavior.

## Visual composition (derived)

No reference image exists, so the composition is **derived** from the implemented DSG-03/04 authentication shell to keep one experience:

- Same borderless wave background, Meduza artwork and theme switcher; the artwork stays on the side it holds on the registration page (left on desktop, top band on mobile).
- Same panel width, heading scale, pill fields, primary button and error styling as DSG-04.
- A three-step progress indicator under the heading (`Details`, `Email`, `Phone`), showing completed, current and remaining steps with text, not color alone. Steps that are not required are omitted.
- Heading `Complete your account`; supporting line `A few details before you start`. For code steps: `Check your email` / `Verify your phone`, with the destination masked.

## Required states and responsive behavior

| State                         | Behavior                                                                                  |
| ----------------------------- | ----------------------------------------------------------------------------------------- |
| Loading                       | Skeleton of the current step; controls disabled                                           |
| Code sent                     | Status message announced politely; countdown on the resend button                         |
| Wrong code                    | Field error `That code is not correct. N attempts left.`; focus returns to the code field |
| Code expired or attempts used | `Request a new code.`; resend enabled                                                     |
| Throttled                     | `Please wait before requesting another code.` with the remaining time                     |
| Phone already used            | Generic: `This number can't be used. Try another number.`                                 |
| SMS unavailable               | `We can't send a code to this number right now.` No bypass of the requirement             |
| Session expired               | Return to `/login` with a message                                                         |

Desktop and mobile, light and dark, planned separately. Keyboard: every step reachable and operable; code inputs accept typing, paste and backspace across digits; `autocomplete="one-time-code"` and `inputmode="numeric"`. Touch targets ≥44 px. Errors linked with `aria-describedby`; step changes move focus to the step heading. Respect reduced motion.

## Reference inventory

| View          | Path                | Status            |
| ------------- | ------------------- | ----------------- |
| Desktop light | `desktop-light.png` | MISSING_REFERENCE |
| Desktop dark  | `desktop-dark.png`  | MISSING_REFERENCE |
| Mobile light  | `mobile-light.png`  | MISSING_REFERENCE |
| Mobile dark   | `mobile-dark.png`   | MISSING_REFERENCE |

No visual comparison or rendered validation has occurred. Implementation requires a separate UI authorization and the B-01 grant.
