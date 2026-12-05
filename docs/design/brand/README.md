# Official brand asset inventory

**Updated 2026-12-04.** This directory is reserved for owner-supplied original brand assets. No file has been placed here yet. The owner supplied production-quality sources for individual pages; they are stored beside those pages and listed below. Optimized runtime derivatives live in `apps/web/public/brand/`.

The [imported presentation sheets](../IMPORT_MANIFEST.md) also show an MR mark, wordmark, robotized Meduza and older jellyfish-only symbols embedded in mockups. Those crops are references only, not sources. The current MR identity must not be replaced by the older jellyfish-only mark.

| Asset | Status | Source | Runtime derivative |
| --- | --- | --- | --- |
| MR mark with Meduzellar wordmark | SUPPLIED (single transparent lockup) | [WebP 2172×724](../pages/01-welcome/f9b9a4f3-39d0-418f-91b7-5f86b1f14ab9.webp) | `brand/welcome/wordmark.webp` |
| Standalone MR company logo | MISSING_ASSET | Only the combined lockup exists | — |
| Logo variants for light and dark mode | MISSING_ASSET | The single lockup is used on both themes | — |
| Favicon | RUNTIME_ONLY | No recorded editable source; master SVG still required for release (icons are SVG only) | `brand/welcome/favicon.svg` |
| Robotized Meduza, Welcome pose | SUPPLIED | [Transparent WebP 1343×1171](../pages/01-welcome/dc019649-36d3-4fd4-8d80-6c05eb872598.webp) | `brand/welcome/meduza{,-480,-800}.webp` |
| Robotized Meduza, workspace pose | SUPPLIED | [Transparent WebP 1920×819](../pages/01-welcome/d84b8776-1481-45d2-8b48-d6a9ec272697.webp) (copy in `pages/02-user-office/`) | `brand/identity/meduza{,-640}.webp` |
| Welcome light environment | SUPPLIED | [WebP 1672×941](../pages/01-welcome/1c3a1ebf-6381-4510-9707-23229763463f.webp) | `brand/welcome/environment-light.webp` |
| Dark city background | SUPPLIED | [WebP 1672×941](../pages/01-welcome/47c8ad68-2720-47c8-84b2-ecf2f74c762e.webp) (copy in `pages/02-user-office/`) | `brand/identity/city-mobile-dark.webp` |
| Workspace desktop wave backgrounds | SUPPLIED | [Light master](../pages/02-user-office/waves-desktop-light.webp), [dark master](../pages/02-user-office/waves-desktop-dark.webp), both lossless WebP | `brand/identity/waves-desktop-{light,dark}.webp` |
| Light city background, mobile | SUPPLIED | [WebP 941×1672](../pages/02-user-office/f2e0ce49-0128-4e38-8091-489abfc14833.webp) | `brand/identity/city-mobile-light.webp` |
| User icon | SUPPLIED | [Transparent WebP 1254×1254](../pages/02-user-office/c6ba1f5f-f14a-47f9-93ec-9c8ab22fe28a.webp) | `brand/identity/user.webp` |
| Office icon | SUPPLIED | [Transparent WebP 1254×1254](../pages/02-user-office/c72b8d22-522c-4a72-b6ab-1769e040d548.webp) | `brand/identity/office.webp` |
| Welcome dark and mobile environments | MISSING_ASSET | Dark Welcome reuses the light environment under a navy grade | — |
| Authentication mascot | MISSING_ASSET | Needed for login and registration (DSG-03/04) | — |
| AI assistant mascot | MISSING_ASSET | Needed for Custom AI (DSG-14) | — |
| Coming Soon and 404 artwork | RUNTIME_ONLY | Carried over from the retired Pre-Launch app without recorded editable sources | `art/*`, `brand/404/*` |

Usage rights and final brand approval for public release are not recorded here. Do not use an unrelated asset as a substitute. Derive runtime copies from the sources above and keep documentation sources outside production bundles.
