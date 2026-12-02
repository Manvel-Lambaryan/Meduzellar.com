# DSG-01 Welcome — proposed semantic tokens

**Status:** PROPOSED / VISUAL_VALIDATION_REQUIRED / NOT OWNER APPROVED (2026-12-01). These are concrete candidates for owner review, based on [the Phase A token direction](../../DESIGN_TOKENS.md), the four low-resolution Welcome references and WCAG AA contrast calculations on **solid** surfaces. They are not production pins and no UI implementation uses them yet. Glass and image overlays must be measured from rendered output with the supplied official art.

## Color roles

| Semantic role | Light proposal | Dark proposal | Intended use |
| --- | --- | --- | --- |
| `background` | `#FFFFFF` | `#102039` | Opaque canvas and fallback under art |
| `surface` | `#F5F9FF` | `#102B50` | Solid card/control fallback under glass |
| `text` | `#102039` | `#FFFFFF` | Primary heading and body |
| `text-muted` | `#354B68` | `#DCE9FC` | Supporting copy |
| `interactive` | `#2456A6` | `#3975C3` | Primary button fill |
| `interactive-hover` | `#1C4A95` | `#3269B2` | Hover fill |
| `interactive-active` | `#173E7E` | `#2456A6` | Pressed fill |
| `on-interactive` | `#FFFFFF` | `#FFFFFF` | Button label; solid fill only |
| `focus` | `#2456A6` | `#66D8F2` | 2 px visible outline with 2 px offset |
| `border` | `#738AA8` | `#8EB5E6` | Interactive control outline; decorative glass borders may be subtler only when not the sole affordance |
| `accent-decorative` | `#66D8F2` | `#66D8F2` | Glow/highlight only; never light-theme text on white |
| `success` | `#166534` | `#7DD3A7` | Feedback text/icon with label |
| `warning` | `#8A4B00` | `#FBBF24` | Feedback text/icon with label |
| `error` | `#B42318` | `#FF6B6B` | Error text/icon with label |
| `disabled-surface` | `#DCE9FC` | `#20334D` | Disabled control fill |
| `disabled-text` | `#53647A` | `#DCE9FC` | Disabled control label or explanation |

Calculated contrast examples (WCAG relative luminance): `text/background` 16.31:1 in both modes; `text-muted/background` 8.91:1 light and 13.29:1 dark; `on-interactive/interactive` 7.10:1 light and 4.66:1 dark; `focus/background` 7.10:1 light and 9.84:1 dark. The light cyan accent on white is only **1.66:1**, so it is decorative there. These calculations do not prove contrast on semi-transparent glass, gradients or imagery. Rendered normal text must reach 4.5:1; essential UI boundaries and focus must reach 3:1; verify all states and text sizes.

## Typography, spacing and interaction proposals

| Token | Proposed value | Validation need |
| --- | --- | --- |
| `font-body` | `system-ui, "Segoe UI", sans-serif` | Owner font/license decision; inspect Armenian, English and Russian shaping on target devices |
| `font-size-body` / line height | 16 px / 1.5 | Text zoom to 200% without clipping |
| `font-size-support` / line height | 14 px / 1.45 | Never use for dense text over unverified glass |
| `font-size-hero` | `clamp(2.5rem, 5vw, 5rem)` desktop; `clamp(2rem, 8vw, 3rem)` mobile | Compare with genuine references after asset placement and localization |
| `space` | 4, 8, 12, 16, 24, 32, 48, 64 px | Preserve relationship rather than fixed screenshot coordinates |
| `radius-control` / `radius-card` / `radius-hero` | 8 / 16 / 24 px | Visual comparison at desktop and mobile sizes |
| `target-min` | 44×44 CSS px | Verify pointer/touch use and mobile safe areas |
| `focus-outline` | 2 px, 2 px offset | Check against every asset layer, dark/light |
| `motion-fast` / `motion-medium` | 150 / 250 ms | Respect `prefers-reduced-motion`; no essential information in animation |
| `glass-opacity` | Not pinned | Measure contrast with actual background; use opaque `surface` fallback for reduced transparency |
| `breakpoint-review` | 360, 768, 1280 CSS px | Review points, **not** approved CSS breakpoints; tablet layout is derived |

Use `color-scheme` and explicit theme variables; never infer role from raw color name in components. Do not convey success/error by color alone. Do not load an unapproved remote font. The final role values, typography, glass opacity, gradients, shadows and motion remain subject to owner review, official asset verification and rendered accessibility/visual tests.
