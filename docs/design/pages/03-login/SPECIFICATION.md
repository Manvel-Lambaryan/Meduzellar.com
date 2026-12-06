# Login — page specification

- **Page ID:** DSG-03
- **Status:** PLANNING_ONLY; visual references REFERENCE_AVAILABLE (3/4), MISSING_REFERENCE (1/4); LOW_RESOLUTION; REVIEW_REQUIRED; implementation UI_ONLY_AUTHORIZED 2026-12-04 ([record](../../../architecture/AUTH_UI_AUTHORIZATION_2026-12-04.md)); backend NOT_AUTHORIZED.
- **Priority:** P0
- **Responsible domain:** Shared Platform / Identity
- **Proposed route:** `/login` (not an approved public route).
- **Proposed implementation package:** `apps/web` (future Phase B target; directory not created).

## Purpose and contractual boundary

Use the single session flow; generic credential errors, MFA when required, and only enabled social providers (MA-DEC-017).

Follow [the master visual protocol](../../DESIGN_MASTER.md), [design tokens](../../DESIGN_TOKENS.md), the [registry](../../PAGE_REGISTRY.md), [Platform architecture](../../../01-ARCHITECTURE.md), and [related contract](../../../architecture/P0_API_FIELD_CONTRACTS_HY.md). Visual references define appearance only; server-side authorization, input validation, and approved domain contracts govern behavior. No production capability is implied by this specification.

## Visual composition

Apply the Sapphire Futuristic Glass identity. Use immersive branding appropriate to entry and authentication. Use the imported evidence below for observed layout; mark unresolved or unreferenced decisions as derived. Keep decorative mascot or background artwork separate from controls and preserve official proportions.

## Required states and responsive behavior

Plan desktop and mobile light/dark compositions separately. Document loading, empty, error, denied, pending and degraded states where the contract allows them. Keep keyboard focus, labels, contrast, text zoom and touch targets usable. Tablet composition is derived until genuine tablet images exist. Do not display unavailable functionality as operational.

## Imported visual evidence

**Directly observed from cropped source images:** Desktop light uses a mascot-led left panel and right sign-in glass form; mobile uses a single vertical form with back, email, password and primary action. Across the available variants, rounded sans-serif typography, sapphire/electric-blue actions, cyan glow, glass panels and icy light or deep-navy dark surfaces recur. Exact font, colors and spacing have not been measured or approved. The mascot appears as embedded illustration where visible, not as an extracted runtime asset. Available themes: dark, light.

**Architecture reconciliation:** Google sign-in and sign-up are approved architecture ([MA-DEC-017](../../../architecture/DECISION_REGISTER_HY.md)); GitHub is enabled for development only ([MA-DEC-020](../../../architecture/DECISION_REGISTER_HY.md)); Apple is an approved future provider; LinkedIn is not approved. A button whose provider the API does not report as configured says that it is unavailable. Remember-me/session behavior must follow Identity contract. The reference is illustrative; the linked API and authorization contracts govern any future controls.

**Accessibility and unresolved details:** Validate contrast over glass and glow, semantic labels, keyboard focus, touch targets, text zoom and responsive reflow during authorized implementation. These small crops contain generated text artifacts. Missing variants, exact typography, component measurements, error/loading states, tablet behavior and the official brand source cannot be established from them. No rendered implementation has been compared.

## Reference inventory

| View | Path | Status |
| --- | --- | --- |
| Desktop light | `desktop-light.webp` | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |
| Desktop dark | `desktop-dark.webp` | MISSING_REFERENCE |
| Mobile light | `mobile-light.webp` | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |
| Mobile dark | `mobile-dark.webp` | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |

Optional `tablet-light.png` and `tablet-dark.png` are absent. The source and extracted crop were visually inspected. The UI-only implementation (2026-12-04) was checked with rendered screenshots, functional and accessibility tests; visual baselines are pending a standardized environment ([record](../../../architecture/AUTH_UI_AUTHORIZATION_2026-12-04.md)). Since 2026-12-05 the form calls the Identity API under the [B-01 development grant](../../../architecture/B01_AUTHORIZATION_RECORD_2026-12-05.md); its visual appearance is unchanged.

## Source and crop provenance

- `desktop-light.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_17_49 PM.webp`; crop `[8, 67, 559, 400]`; 551x333 px. Classification confidence: HIGH.
- `mobile-dark.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_43_02 PM.webp`; crop `[692, 426, 907, 742]`; 215x316 px. Classification confidence: HIGH.
- `mobile-light.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_43_02 PM.webp`; crop `[230, 426, 440, 742]`; 210x316 px. Classification confidence: HIGH.
- Alternative `alternatives/mobile-light-01_17_49.webp` preserves an earlier composition; not owner-approved.
- Alternative `alternatives/mobile-dark-01_17_49.webp` preserves an earlier composition; not owner-approved.
