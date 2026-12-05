# Personal / organization choice — page specification

- **Page ID:** DSG-02
- **Status:** PUBLIC_PREVIEW / VISUAL_PARTIAL (2026-12-04, covered by the `apps/web` Playwright suite). On 2026-12-03 the owner authorized the frontend and selected the four variants in the `01_17_44 PM` presentation sheet, including its compact horizontal mobile cards.
- **Priority:** P0
- **Responsible domain:** Shared Platform / Identity & Organizations
- **Route:** `/workspace/choose`.
- **Implementation package:** `apps/web`.

The preview reuses the approved Welcome MR wordmark and its color preference. The wordmark links to `/barev`. Get Started at `/barev` opens this page. Where supported, the browser slides the pages and moves the supplied mascot illustrations between their rendered positions as a 2.5D transition. Navigation is immediate when reduced motion is requested. The choices report the onboarding availability for the selected workspace type. The preview has no registration destination.

Meduza uses 640 and 1014 px WebP derivatives of the supplied artwork. Desktop uses the [light wave](waves-desktop-light.webp) and [dark wave](waves-desktop-dark.webp) backgrounds. Narrow screens use the light portrait city image and a centered portrait crop from the [owner-supplied dark city image](../01-welcome/47c8ad68-2720-47c8-84b2-ecf2f74c762e.webp). Full visual reproduction still requires high-resolution light artwork and the standalone podium.

The User card uses a 400×290 transparent WebP derivative of the owner-supplied [User icon image](c6ba1f5f-f14a-47f9-93ec-9c8ab22fe28a.webp). The Office card uses a 400×280 transparent WebP derivative of the owner-supplied [Office icon image](c72b8d22-522c-4a72-b6ab-1769e040d548.webp). Both source images are cropped to their visible bounds before export.

## Purpose and contractual boundary

One identity only. Offer personal and organization workspace context; never separate User and Office authentication.

Follow [the master visual protocol](../../DESIGN_MASTER.md), [design tokens](../../DESIGN_TOKENS.md), the [registry](../../PAGE_REGISTRY.md), [Platform architecture](../../../01-ARCHITECTURE.md), and [related contract](../../../architecture/AUTHORIZATION_AND_API_CONTRACTS_HY.md). Visual references define appearance only; server-side authorization, input validation, and approved domain contracts govern behavior. No production capability is implied by this specification.

## Visual composition

Apply the Sapphire Futuristic Glass identity. Use controlled professional glass styling with clear hierarchy. Use the imported evidence below for observed layout; mark unresolved or unreferenced decisions as derived. Keep decorative mascot or background artwork separate from controls and preserve official proportions.

## Required states and responsive behavior

Plan desktop and mobile light/dark compositions separately. Document loading, empty, error, denied, pending and degraded states where the contract allows them. Keep keyboard focus, labels, contrast, text zoom and touch targets usable. Tablet composition is derived until genuine tablet images exist. Do not display unavailable functionality as operational.

## Imported visual evidence

**Directly observed from cropped source images:** Two glass choice cards sit beneath a centered mascot/header on desktop; mobile stacks the cards. The sheets also mix MR marks with an older jellyfish-only header. Across the available variants, rounded sans-serif typography, sapphire/electric-blue actions, cyan glow, glass panels and icy light or deep-navy dark surfaces recur. Exact font, colors and spacing have not been measured or approved. The mascot appears as embedded illustration where visible, not as an extracted runtime asset. Available themes: dark, light.

**Architecture reconciliation:** User/Office labels imply separate identities; approved model is one identity with personal and organization workspaces. Choice must never create separate authentication. The reference is illustrative; the linked API and authorization contracts govern any future controls.

**Accessibility and unresolved details:** The local preview was compared in Chromium at desktop, tablet and mobile widths in both themes. Keyboard order and focus, 44 px controls, 200% text resizing on mobile, and contrast on the preview surfaces were checked. The low-resolution references contain generated text artifacts and lack exact typography, component measurements and approved tablet variants.

## Reference inventory

| View | Path | Status |
| --- | --- | --- |
| Desktop light | `desktop-light.webp` | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |
| Desktop dark | `desktop-dark.webp` | REFERENCE_AVAILABLE; LOW_RESOLUTION; REVIEW_REQUIRED |
| Mobile light | `alternatives/mobile-light-01_17_44.webp` | OWNER_SELECTED; REFERENCE_AVAILABLE; LOW_RESOLUTION |
| Mobile dark | `alternatives/mobile-dark-01_17_44.webp` | OWNER_SELECTED; REFERENCE_AVAILABLE; LOW_RESOLUTION |

Optional `tablet-light.webp` and `tablet-dark.webp` are absent. The tablet preview adapts the desktop layout.

## Source and crop provenance

- `desktop-dark.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_17_44 PM.webp`; crop `[704, 55, 1307, 445]`; 603x390 px. Classification confidence: HIGH.
- `desktop-light.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_17_44 PM.webp`; crop `[65, 55, 665, 445]`; 600x390 px. Classification confidence: HIGH.
- `mobile-dark.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_43_02 PM.webp`; crop `[919, 69, 1135, 391]`; 216x322 px. Classification confidence: HIGH.
- `mobile-light.webp`: `docs/design/incoming/ChatGPT Image Dec 1, 2026, 01_43_02 PM.webp`; crop `[692, 69, 907, 391]`; 215x322 px. Classification confidence: HIGH.
- `alternatives/mobile-light-01_17_44.webp`: owner-selected mobile composition, 174×313 px.
- `alternatives/mobile-dark-01_17_44.webp`: owner-selected mobile composition, 173×313 px.
