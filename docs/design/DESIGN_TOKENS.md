# Meduzellar design tokens — Phase A planning

The owner-approved **direction** is Sapphire Futuristic Glass: sapphire blue and ice white in light mode, deep navy in dark mode, restrained cyan illumination, professional type, rounded geometry, and accessible controls. No precise color, font, size, spacing, radius, opacity, shadow, gradient stop, breakpoint, or motion value is approved by the visual protocol. All numeric values below are **PROPOSED / VISUAL_VALIDATION_REQUIRED**. They are starting hypotheses from the [Phase A UX inventory](../architecture/ROADMAP_AND_VALIDATION_HY.md), not implementation pins. Refine them against genuine page references and accessibility checks before adoption.

## Evidence from imported references

The [15 visually inspected composites](IMPORT_MANIFEST.md) consistently show an MR mark and robotized Meduza, blue-to-cyan luminous actions, icy pale surfaces in light compositions, deep-navy surfaces in dark compositions, rounded glass panels, soft glow and strong heading hierarchy. These are **OBSERVED VISUAL CHARACTERISTICS**, not measured values or approved runtime assets. Screens are small crops from generated presentation sheets; text, exact typography, contrast, color codes, blur and spacing cannot be reliably sampled as production tokens. The older jellyfish-only symbol visible in some interface mockups does not supersede the MR corporate identity. Existing proposed numeric values below remain proposals pending owner visual review and accessibility validation.

## Color modes and semantic color

| Role                  | Light proposal | Dark proposal | Status                                           |
| --------------------- | -------------- | ------------- | ------------------------------------------------ |
| Canvas                | `#FFFFFF`      | `#102039`     | PROPOSED                                         |
| Surface               | `#F5F9FF`      | `#102B50`     | PROPOSED                                         |
| Primary text          | `#102039`      | `#FFFFFF`     | PROPOSED                                         |
| Secondary text        | `#354B68`      | `#DCE9FC`     | PROPOSED; contrast check required                |
| Primary action        | `#2456A6`      | `#3975C3`     | PROPOSED; contrast check required                |
| Accent / illumination | `#66D8F2`      | `#66D8F2`     | PROPOSED; decorative use until contrast verified |
| Border                | `#CBDCF3`      | `#3975C3`     | PROPOSED                                         |

Semantic roles must include `background`, `surface`, `text`, `text-muted`, `interactive`, `interactive-hover`, `interactive-active`, `focus`, `border`, `success`, `warning`, `error`, and `disabled` for both modes. The roles are **REQUIRED**; their exact values, especially feedback colors, are **UNSPECIFIED / VISUAL_VALIDATION_REQUIRED**. Do not use the accent color as a sole status signal. Never convey status through color alone.

## Midnight mode (MA-DEC-029, implemented)

A third appearance beside Light and Dark: pure black first, deep navy surfaces, sapphire accents, restrained light. Owner-supplied values, implemented as `--midnight-*` custom properties in `apps/web/src/app/globals.css`; they exist only under `html[data-theme='midnight']`, so Light and Dark never read them.

| Token                                         | Value                     | Role                                                                                          |
| --------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------- |
| `--midnight-bg`                               | `#000000`                 | Primary background                                                                            |
| `--midnight-bg-2`                             | `#030711`                 | Secondary background, Chat canvas                                                             |
| `--midnight-navy`                             | `#00152E`                 | Deep navy light in backgrounds                                                                |
| `--midnight-surface`                          | `#071020`                 | Component surface                                                                             |
| `--midnight-raised`                           | `#0A1628`                 | Elevated surface, menus, dialogs                                                              |
| `--midnight-hover`                            | `#102039`                 | Hover surface                                                                                 |
| `--midnight-line`                             | `#172B46`                 | Border                                                                                        |
| `--midnight-line-strong`                      | `#24406A`                 | Emphasised border (derived)                                                                   |
| `--midnight-accent`                           | `#2563EB`                 | Primary action fill (white text 5.2:1)                                                        |
| `--midnight-accent-2`                         | `#3979C9`                 | Secondary accent, action borders                                                              |
| `--midnight-accent-text`                      | `#7FB2FF`                 | Accent text, icons and focus rings (derived for contrast: 9.7:1 on black, 8.4:1 on `#0A1628`) |
| `--midnight-ink`                              | `#F5F7FA`                 | Primary text                                                                                  |
| `--midnight-soft`                             | `#A5B5CC`                 | Secondary text                                                                                |
| `--midnight-muted`                            | `#788BA5`                 | Muted text (6.0:1 on black)                                                                   |
| `--midnight-glass`, `--midnight-glass-strong` | `#071020CC`, `#0A1628EB`  | Glass panels                                                                                  |
| `--midnight-tint`, `--midnight-glow`          | `#2563EB1F`, `#2563EB33`  | Selection tint, restrained glow                                                               |
| `--midnight-waves`                            | owner-supplied wave image | Page background (desktop and portrait crops)                                                  |

A new component inherits Midnight by writing its dark value as `light-dark(<light>, var(--midnight-<role>, <dark>))`. Status colours (error, warning, success) keep their Dark values.

## Typography

Use a professional, legible type system with clear heading, body, label, caption, and numeric hierarchy (**APPROVED DIRECTION**). Exact font family, weights, type scale, tracking, and line heights are **UNSPECIFIED / VISUAL_VALIDATION_REQUIRED**. Proposed body baseline: 16 px with 1.5 line height; proposed minimum supporting text: 14 px. Keep Armenian, English, and Russian legible without font substitution artifacts. Avoid loading an unapproved remote font or treating a reference's apparent font as a licensed asset.

## Spacing and geometry

Proposed spacing scale: 4, 8, 12, 16, 24, 32, 48, 64 px. Proposed radii: 8 px controls, 16 px cards, 24 px feature surfaces, full radius for pills. All are **PROPOSED / VISUAL_VALIDATION_REQUIRED**. Keep spacing relationships consistent and preserve sufficient room for localization and zoom.

## Glass, gradients, shadows, glow

Controlled glassmorphism, elegant gradients, soft cyan illumination, and consistent rounded geometry are **APPROVED DIRECTION**. Proposed light glass: translucent white surface with subtle border; proposed dark glass: translucent navy surface with subtle border. Blur, opacity, shadow spread, cyan glow intensity, gradient colors/stops, and layering are **UNSPECIFIED / VISUAL_VALIDATION_REQUIRED**. Provide opaque fallbacks, respect reduced transparency and reduced motion preferences, and maintain text contrast over every layered background. Do not place required content inside a decorative image.

## Responsive behavior

Desktop and mobile must have purpose-built compositions (**REQUIRED**). Tablet may use a derived layout until a genuine tablet reference arrives. Proposed viewport review points: 360, 768, and 1280 px; these are **PROPOSED**, not fixed CSS breakpoints. Reflow rather than shrink; maintain readable content, no horizontal clipping, safe areas, and touch targets proposed at least 44 × 44 CSS px. Verify actual references and device behavior before selecting final breakpoints.

## Interactive states

Every control needs default, hover where relevant, visible keyboard focus, active, disabled, loading, success/error feedback, and touch behavior (**REQUIRED**). Proposed focus treatment is a 2 px high-contrast outline with offset; final color and geometry require contrast and visual validation. Loading must not erase context, and disabled state must retain explanatory text where needed.

## Accessibility and validation

Use semantic controls and labels, logical heading order, keyboard access, screen reader names, visible focus, adequate contrast, and text resizing. Target WCAG AA according to the [Technology Card](../TECH_CARD.md). Verify contrast on solid and glass surfaces, dark and light modes, error and focus states; do not claim compliance from token proposals alone. Respect reduced motion. Capture rendered desktop/mobile light/dark states and compare with genuine references during authorized implementation.
