# Welcome — page specification

**2026-12-01 scoped update:** the owner [conditionally authorized DSG-01 implementation](../../../architecture/PHASE_B_AUTHORIZATION_2026-12-01.md) after B-00 mandatory validation and official design asset verification. The PLANNING_ONLY status below reflects the page's current implementation state until those prerequisites pass; it does not supersede the new grant.

**Readiness proposals:** [official asset requirements](ASSET_REQUIREMENTS.md) and [proposed semantic tokens](PROPOSED_SEMANTIC_TOKENS.md) are prepared for owner review. Neither document supplies an approved source asset or pins final numeric tokens.

- **Page ID:** DSG-01
- **Status:** PLANNING_ONLY; visual references REFERENCE_AVAILABLE (4/4), MISSING_REFERENCE (0/4); LOW_RESOLUTION; REVIEW_REQUIRED; implementation NOT_AUTHORIZED.
- **Priority:** P0
- **Responsible domain:** Shared Platform / public experience
- **Proposed route:** `/welcome` (not an approved public route).
- **Proposed implementation package:** `apps/web` (future Phase B target; directory not created).

## Purpose and contractual boundary

Public brand entry; point to available destinations without fabricated adoption statistics.

Follow [the master visual protocol](../../DESIGN_MASTER.md), [design tokens](../../DESIGN_TOKENS.md), the [registry](../../PAGE_REGISTRY.md), [Platform architecture](../../../01-ARCHITECTURE.md), and [related contract](../../../architecture/P0_TRACEABILITY_HY.md). Visual references define appearance only; server-side authorization, input validation, and approved domain contracts govern behavior. No production capability is implied by this specification.

## Visual composition

Apply the Sapphire Futuristic Glass identity. Use immersive branding appropriate to entry and authentication. Use the imported evidence below for observed layout; mark unresolved or unreferenced decisions as derived. Keep decorative mascot or background artwork separate from controls and preserve official proportions.

## Required states and responsive behavior

Plan desktop and mobile light/dark compositions separately. Document loading, empty, error, denied, pending and degraded states where the contract allows them. Keep keyboard focus, labels, contrast, text zoom and touch targets usable. Tablet composition is derived until genuine tablet images exist. Do not display unavailable functionality as operational.

## Imported visual evidence

**Directly observed from cropped source images:** Desktop hero places MR wordmark/navigation above a left headline and CTA pair, with a large robotized Meduza on the right; mobile stacks mascot, heading and actions. Across the available variants, rounded sans-serif typography, sapphire/electric-blue actions, cyan glow, glass panels and icy light or deep-navy dark surfaces recur. Exact font, colors and spacing have not been measured or approved. The mascot appears as embedded illustration where visible, not as an extracted runtime asset. Available themes: dark, light.

**Architecture reconciliation:** Illustrative user/project/country counts and a Watch Demo action are unverified; do not present them as live facts or functionality. The reference is illustrative; the linked API and authorization contracts govern any future controls.

**Accessibility and unresolved details:** Validate contrast over glass and glow, semantic labels, keyboard focus, touch targets, text zoom and responsive reflow during authorized implementation. These small crops contain generated text artifacts. Missing variants, exact typography, component measurements, error/loading states, tablet behavior and the official brand source cannot be established from them. No rendered implementation has been compared.

## Reference inventory

| View | Path | Status |
| --- | --- | --- |
| Desktop light | `desktop-light.png` | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |
| Desktop dark | `desktop-dark.png` | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |
| Mobile light | `mobile-light.png` | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |
| Mobile dark | `mobile-dark.png` | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |

Optional `tablet-light.png` and `tablet-dark.png` are absent. The source and extracted crop were visually inspected; no rendered implementation comparison or validation has occurred. Phase B remains NOT_GRANTED.

## Source and crop provenance

- `desktop-dark.png`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_17_19 PM.png`; crop `[796, 25, 1353, 378]`; 557x353 px. Classification confidence: HIGH.
- `desktop-light.png`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_17_19 PM.png`; crop `[242, 25, 787, 378]`; 545x353 px. Classification confidence: HIGH.
- `mobile-dark.png`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_43_02 PM.png`; crop `[463, 69, 677, 391]`; 214x322 px. Classification confidence: HIGH.
- `mobile-light.png`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_43_02 PM.png`; crop `[230, 69, 440, 391]`; 210x322 px. Classification confidence: HIGH.
- Alternative `alternatives/mobile-light-01_17_19.png` preserves an earlier composition; not owner-approved.
- Alternative `alternatives/mobile-dark-01_17_19.png` preserves an earlier composition; not owner-approved.
