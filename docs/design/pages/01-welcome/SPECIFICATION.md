# Welcome — page specification

**Local Light and Dark preview.** The owner approved the original Desktop Light preview and subsequently requested Dark mode. The theme switch follows the inspected desktop Dark reference and proposed dark semantic tokens; narrow screens reuse the responsive stacked layout and adapt it to the dark palette. The supplied light environment and transparent Meduza are reused under a derived navy overlay. Dedicated dark artwork, full responsive design review and release approval remain pending. The [original conditional authorization](../../../architecture/PHASE_B_AUTHORIZATION_2026-12-01.md) governs the remaining scope.

| Preview asset                    | Owner-supplied source                                        |
| -------------------------------- | ------------------------------------------------------------ |
| Light environment                | [WebP, 1672 × 941](1c3a1ebf-6381-4510-9707-23229763463f.webp)  |
| Transparent Meduza               | [WebP, 1343 × 1171](dc019649-36d3-4fd4-8d80-6c05eb872598.webp) |
| Transparent MR mark and wordmark | [WebP, 2172 × 724](f9b9a4f3-39d0-418f-91b7-5f86b1f14ab9.webp)  |

The runtime copies are optimized images in `apps/web/public/brand/welcome`. The page links to its own platform overview, which describes planned capabilities. The color and size choices from the [proposed tokens](PROPOSED_SEMANTIC_TOKENS.md) are for preview review.

The header has a compact wordmark and separate Light and Dark controls. Get Started links to the platform overview. Watch Demo is disabled and identified as unavailable. The three glass panels link to capability descriptions with no adoption metrics.

The dark scene uses a sapphire grade on the supplied environment, a localized text gradient, separate glass spheres and a ground light. A layered CSS podium approximates the reference in both themes. Standalone dark and mobile environment artwork and the standalone reference podium are still missing.

The Meduzellar Ecosystem section continues the hero's lighting into a glass showcase. Marketplace, Professional Network, Messenger and Meduzellar AI each have an icon, tagline and development status. The cards describe planned capabilities, with four columns on desktop, two on tablet and one on mobile. The hero capability links point to the corresponding cards.

The preview is reviewed in Chromium across both themes at 1920 × 1080, 1440 × 900, 1366 × 768, 768 × 1024, 390 × 844 and 360 × 800. Smaller screens can scroll naturally to the complete capability panel.

- **Page ID:** DSG-01
- **Status:** PUBLIC_PREVIEW (2026-12-04). Served by `apps/web` at `/barev` and covered by the Playwright route, behavior, axe WCAG 2.2 AA and visual baseline tests in light and dark. Dedicated dark and mobile artwork and a complete responsive design review remain pending.
- **Priority:** P0
- **Responsible domain:** Shared Platform / public experience
- **Route:** `/barev` only. Both local preview and the single Vercel application open `/workspace/choose` from Get Started. The platform overview remains available through the Welcome page's section links.
- **Implementation:** `apps/web/src/app/barev`. The site root `/` shows the temporary Coming Soon page, so Welcome is reached only by entering `/barev`.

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

**Accessibility and unresolved details:** Validate contrast over glass and glow, semantic labels, keyboard focus, touch targets, text zoom and responsive reflow during authorized implementation. The rendered preview has been compared with the four imported crops. The crops contain generated text artifacts and cannot establish exact typography, component measurements, or original environment layers.

## Reference inventory

| View          | Path                | Status                                               |
| ------------- | ------------------- | ---------------------------------------------------- |
| Desktop light | `desktop-light.webp` | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |
| Desktop dark  | `desktop-dark.webp`  | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |
| Mobile light  | `mobile-light.webp`  | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |
| Mobile dark   | `mobile-dark.webp`   | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |

Optional `tablet-light.webp` and `tablet-dark.webp` are absent. The low-resolution references preserve the original composition for comparison with the preview.

## Source and crop provenance

- `desktop-dark.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_17_19 PM.webp`; crop `[796, 25, 1353, 378]`; 557x353 px. Classification confidence: HIGH.
- `desktop-light.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_17_19 PM.webp`; crop `[242, 25, 787, 378]`; 545x353 px. Classification confidence: HIGH.
- `mobile-dark.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_43_02 PM.webp`; crop `[463, 69, 677, 391]`; 214x322 px. Classification confidence: HIGH.
- `mobile-light.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_43_02 PM.webp`; crop `[230, 69, 440, 391]`; 210x322 px. Classification confidence: HIGH.
- Alternative `alternatives/mobile-light-01_17_19.webp` preserves an earlier composition; not owner-approved.
- Alternative `alternatives/mobile-dark-01_17_19.webp` preserves an earlier composition; not owner-approved.
