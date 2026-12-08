# Onboarding — page specification

- **Page ID:** DSG-05
- **Status:** PLANNING_ONLY; visual references MISSING_REFERENCE; implementation NOT_AUTHORIZED.
- **Priority:** P0
- **Responsible domain:** Shared Platform / Identity & Organizations
- **Proposed route:** `/onboarding` (not an approved public route).
- **Proposed implementation package:** `apps/web` (future Phase B target; directory not created).

**2026-12-08:** the [B-03a authorization](../../../architecture/B03A_AUTHORIZATION_AND_IMPLEMENTATION_2026-12-08.md) allows a development-only `/onboarding` for the User professional profile, derived from the auth pages. This supersedes the status above for that scope; references are still missing.

## Purpose and contractual boundary

Progress through profile and workspace setup only as approved; allow pending verification states.

Follow [the master visual protocol](../../DESIGN_MASTER.md), [design tokens](../../DESIGN_TOKENS.md), the [registry](../../PAGE_REGISTRY.md), [Platform architecture](../../../01-ARCHITECTURE.md), and [related contract](../../../architecture/AUTHORIZATION_AND_API_CONTRACTS_HY.md). Visual references define appearance only; server-side authorization, input validation, and approved domain contracts govern behavior. No production capability is implied by this specification.

## Visual composition

Apply the Sapphire Futuristic Glass identity. Use immersive branding appropriate to entry and authentication. Derive layout details only after genuine references arrive; mark any unreferenced design decision as derived. Keep decorative mascot or background artwork separate from controls and preserve official proportions.

## Required states and responsive behavior

Plan desktop and mobile light/dark compositions separately. Document loading, empty, error, denied, pending and degraded states where the contract allows them. Keep keyboard focus, labels, contrast, text zoom and touch targets usable. Tablet composition is derived until genuine tablet images exist. Do not display unavailable functionality as operational.

## Reference inventory

| View | Path | Status |
| --- | --- | --- |
| Desktop light | `desktop-light.webp` | MISSING_REFERENCE |
| Desktop dark | `desktop-dark.webp` | MISSING_REFERENCE |
| Mobile light | `mobile-light.webp` | MISSING_REFERENCE |
| Mobile dark | `mobile-dark.webp` | MISSING_REFERENCE |

Optional `tablet-light.webp` and `tablet-dark.webp` are absent. No visual comparison or rendered validation has occurred. Phase B remains NOT_GRANTED.
