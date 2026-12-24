# Messenger — page specification

- **Page ID:** DSG-12
- **2026-12-07:** the owner authorized a frontend-only Chat preview at `/chat` with development fixtures and supplied four approved desktop dark references (private, group, channel, AI) in [`approved-2026-12-07/`](approved-2026-12-07/). See the [authorization record](../../../architecture/CHAT_UI_AUTHORIZATION_2026-12-07.md). Light and phone compositions are derived from them; backend messaging stays unauthorized.
- **Status (before 2026-12-07):** PLANNING_ONLY; visual references REFERENCE_AVAILABLE (4/4), MISSING_REFERENCE (0/4); LOW_RESOLUTION; REVIEW_REQUIRED; implementation NOT_AUTHORIZED.
- **2026-12-12:** message actions, reactions, pins, search, chat options and privacy settings were added to the private chat in the existing layout and tokens; the states are in [MA-DEC-037](../../../architecture/MESSENGER_PRIVATE_COMPLETION_2026-12-12.md). No new reference images exist for them: their look is derived.
- **Priority:** P0
- **Responsible domain:** Messenger with translation
- **Proposed route:** `/messages` (not an approved public route).
- **Proposed implementation package:** `apps/web` (future Phase B target; directory not created).

## Purpose and contractual boundary

Durable 1:1 text and history with optional text translation; retain original message and distinguish delivery from presence.

Follow [the master visual protocol](../../DESIGN_MASTER.md), [design tokens](../../DESIGN_TOKENS.md), the [registry](../../PAGE_REGISTRY.md), [Platform architecture](../../../01-ARCHITECTURE.md), and [related contract](../../../architecture/P0_API_FIELD_CONTRACTS_HY.md). Visual references define appearance only; server-side authorization, input validation, and approved domain contracts govern behavior. No production capability is implied by this specification.

## Visual composition

Apply the Sapphire Futuristic Glass identity. Use focused operational styling with restrained glass and illumination. Use the imported evidence below for observed layout; mark unresolved or unreferenced decisions as derived. Keep decorative mascot or background artwork separate from controls and preserve official proportions.

## Required states and responsive behavior

Plan desktop and mobile light/dark compositions separately. Document loading, empty, error, denied, pending and degraded states where the contract allows them. Keep keyboard focus, labels, contrast, text zoom and touch targets usable. Tablet composition is derived until genuine tablet images exist. Do not display unavailable functionality as operational.

## Imported visual evidence

**Directly observed from cropped source images:** Desktop has sidebar, conversation list and chat pane; mobile shows a condensed conversation list with bottom navigation. Across the available variants, rounded sans-serif typography, sapphire/electric-blue actions, cyan glow, glass panels and icy light or deep-navy dark surfaces recur. Exact font, colors and spacing have not been measured or approved. The mascot appears as embedded illustration where visible, not as an extracted runtime asset. Available themes: dark, light.

**Architecture reconciliation:** Group chat and call buttons belong to P1; P0 is durable 1:1 text with original message retained when translated. The reference is illustrative; the linked API and authorization contracts govern any future controls.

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

- `desktop-dark.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_18_16 PM.webp`; crop `[27, 77, 674, 397]`; 647x320 px. Classification confidence: HIGH.
- `desktop-light.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_18_10 PM.webp`; crop `[13, 107, 676, 419]`; 663x312 px. Classification confidence: HIGH.
- `mobile-dark.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_43_11 PM.webp`; crop `[236, 403, 454, 738]`; 218x335 px. Classification confidence: HIGH.
- `mobile-light.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_43_11 PM.webp`; crop `[236, 61, 454, 397]`; 218x336 px. Classification confidence: HIGH.
