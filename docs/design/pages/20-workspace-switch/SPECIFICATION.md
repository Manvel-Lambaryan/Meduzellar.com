# Workspace switch — page specification

- **Page ID:** DSG-20
- **Status:** PLANNING_ONLY; visual references REFERENCE_AVAILABLE (2/4), MISSING_REFERENCE (2/4); LOW_RESOLUTION; REVIEW_REQUIRED; implementation NOT_AUTHORIZED.
- **Priority:** P0
- **Responsible domain:** Shared Platform / Organizations
- **Proposed route:** `/workspaces` (not an approved public route).
- **Proposed implementation package:** `apps/web` (future Phase B target; directory not created).

## Purpose and contractual boundary

Show personal and authorized organization contexts; recheck membership on each switch.

Follow [the master visual protocol](../../DESIGN_MASTER.md), [design tokens](../../DESIGN_TOKENS.md), the [registry](../../PAGE_REGISTRY.md), [Platform architecture](../../../01-ARCHITECTURE.md), and [related contract](../../../architecture/AUTHORIZATION_AND_API_CONTRACTS_HY.md). Visual references define appearance only; server-side authorization, input validation, and approved domain contracts govern behavior. No production capability is implied by this specification.

## Visual composition

Apply the Sapphire Futuristic Glass identity. Use controlled professional glass styling with clear hierarchy. Use the imported evidence below for observed layout; mark unresolved or unreferenced decisions as derived. Keep decorative mascot or background artwork separate from controls and preserve official proportions.

## Required states and responsive behavior

Plan desktop and mobile light/dark compositions separately. Document loading, empty, error, denied, pending and degraded states where the contract allows them. Keep keyboard focus, labels, contrast, text zoom and touch targets usable. Tablet composition is derived until genuine tablet images exist. Do not display unavailable functionality as operational.

## Imported visual evidence

**Directly observed from cropped source images:** Dark desktop frames a workspace selection modal over a blurred background; mobile uses a full-height list with selected state. Across the available variants, rounded sans-serif typography, sapphire/electric-blue actions, cyan glow, glass panels and icy light or deep-navy dark surfaces recur. Exact font, colors and spacing have not been measured or approved. The mascot appears as embedded illustration where visible, not as an extracted runtime asset. Available themes: dark.

**Architecture reconciliation:** Listed organizations and membership are illustrative. Current membership and authorization must be rechecked on switch. The reference is illustrative; the linked API and authorization contracts govern any future controls.

**Accessibility and unresolved details:** Validate contrast over glass and glow, semantic labels, keyboard focus, touch targets, text zoom and responsive reflow during authorized implementation. These small crops contain generated text artifacts. Missing variants, exact typography, component measurements, error/loading states, tablet behavior and the official brand source cannot be established from them. No rendered implementation has been compared.

## Reference inventory

| View | Path | Status |
| --- | --- | --- |
| Desktop light | `desktop-light.webp` | MISSING_REFERENCE |
| Desktop dark | `desktop-dark.webp` | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |
| Mobile light | `mobile-light.webp` | MISSING_REFERENCE |
| Mobile dark | `mobile-dark.webp` | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |

Optional `tablet-light.webp` and `tablet-dark.webp` are absent. The source and extracted crop were visually inspected; no rendered implementation comparison or validation has occurred. Phase B remains NOT_GRANTED.

## Source and crop provenance

- `desktop-dark.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_18_28 PM.webp`; crop `[36, 432, 451, 707]`; 415x275 px. Classification confidence: HIGH.
- `mobile-dark.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_43_25 PM.webp`; crop `[220, 419, 517, 748]`; 297x329 px. Classification confidence: HIGH.
