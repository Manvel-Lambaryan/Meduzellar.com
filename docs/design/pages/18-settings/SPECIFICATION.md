# Settings — page specification

- **Page ID:** DSG-18
- **Status:** PLANNING_ONLY; visual references REFERENCE_AVAILABLE (4/4), MISSING_REFERENCE (0/4); LOW_RESOLUTION; REVIEW_REQUIRED; implementation NOT_AUTHORIZED.
- **Priority:** P0
- **Responsible domain:** Shared Platform / Identity & Notifications
- **Proposed route:** `/settings` (not an approved public route).
- **Proposed implementation package:** `apps/web` (future Phase B target; directory not created).

## Purpose and contractual boundary

Account, sessions, language, notification preferences and workspace context; sensitive changes need re-auth as specified.

Follow [the master visual protocol](../../DESIGN_MASTER.md), [design tokens](../../DESIGN_TOKENS.md), the [registry](../../PAGE_REGISTRY.md), [Platform architecture](../../../01-ARCHITECTURE.md), and [related contract](../../../architecture/AUTHORIZATION_AND_API_CONTRACTS_HY.md). Visual references define appearance only; server-side authorization, input validation, and approved domain contracts govern behavior. No production capability is implied by this specification.

## Visual composition

Apply the Sapphire Futuristic Glass identity. Use controlled professional glass styling with clear hierarchy. Use the imported evidence below for observed layout; mark unresolved or unreferenced decisions as derived. Keep decorative mascot or background artwork separate from controls and preserve official proportions.

## Required states and responsive behavior

Plan desktop and mobile light/dark compositions separately. Document loading, empty, error, denied, pending and degraded states where the contract allows them. Keep keyboard focus, labels, contrast, text zoom and touch targets usable. Tablet composition is derived until genuine tablet images exist. Do not display unavailable functionality as operational.

## Imported visual evidence

**Directly observed from cropped source images:** Desktop uses a left settings menu with profile/account form to the right; mobile shows grouped settings rows and bottom navigation. Across the available variants, rounded sans-serif typography, sapphire/electric-blue actions, cyan glow, glass panels and icy light or deep-navy dark surfaces recur. Exact font, colors and spacing have not been measured or approved. The mascot appears as embedded illustration where visible, not as an extracted runtime asset. Available themes: dark, light.

**Architecture reconciliation:** Visible fields and badges are illustrative. Sensitive account/session changes require approved contract and re-authentication where specified. The reference is illustrative; the linked API and authorization contracts govern any future controls.

**Accessibility and unresolved details:** Validate contrast over glass and glow, semantic labels, keyboard focus, touch targets, text zoom and responsive reflow during authorized implementation. These small crops contain generated text artifacts. Missing variants, exact typography, component measurements, error/loading states, tablet behavior and the official brand source cannot be established from them. No rendered implementation has been compared.

## Reference inventory

| View | Path | Status |
| --- | --- | --- |
| Desktop light | `desktop-light.webp` | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |
| Desktop dark | `desktop-dark.webp` | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |
| Mobile light | `mobile-light.webp` | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |
| Mobile dark | `mobile-dark.webp` | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |

Optional `tablet-light.webp` and `tablet-dark.webp` are absent. The source and extracted crop were visually inspected; no rendered implementation comparison or validation has occurred. Phase B remains NOT_GRANTED.

## Source and crop provenance

- `desktop-dark.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_18_16 PM.webp`; crop `[690, 408, 1346, 751]`; 656x343 px. Classification confidence: HIGH.
- `desktop-light.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_18_10 PM.webp`; crop `[692, 425, 1352, 758]`; 660x333 px. Classification confidence: HIGH.
- `mobile-dark.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_43_11 PM.webp`; crop `[920, 403, 1136, 738]`; 216x335 px. Classification confidence: HIGH.
- `mobile-light.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_43_11 PM.webp`; crop `[920, 61, 1136, 397]`; 216x336 px. Classification confidence: HIGH.
