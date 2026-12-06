# MEDUZELLAR — MASTER VISUAL DESIGN PROTOCOL

Version: 1.0

## 1. Authority

This document defines the canonical visual design direction of Meduzellar.

All frontend engineers, Codex CLI agents, Claude Code agents and other authorized development agents must follow this document.

The supplied page reference images establish the intended visual appearance.

Approved architecture, security requirements, business rules and implementation phase restrictions remain authoritative.

## 2. Design Identity

Design system: Meduzellar Sapphire Futuristic Glass.

Core visual characteristics:

- Premium futuristic aesthetics.
- Sapphire blue and ice white colors.
- Deep navy dark mode.
- High-quality robotized Meduza mascot.
- Official Meduzellar logo.
- Controlled glassmorphism.
- Elegant gradients.
- Professional typography.
- Soft cyan illumination.
- Consistent rounded geometry.
- Clear visual hierarchy.
- Responsive layouts.
- Accessible interactive elements.

Do not independently redesign the Meduzellar brand.

## 3. Mandatory Page Discovery

Before working on any page:

1. Read this document.
2. Read DESIGN_TOKENS.md.
3. Read PAGE_REGISTRY.md.
4. Identify the requested page.
5. Locate its directory inside docs/design/pages/.
6. Read its SPECIFICATION.md.
7. Visually inspect its available reference images.
8. Read related architectural and API contracts.
9. Identify applicable security requirements.
10. Verify implementation authorization.

Never skip reference image inspection when the task requires visual fidelity.

If an image cannot be inspected, report that limitation.

## 4. Reference Image Rules

Each page may contain:

- desktop-light.webp
- desktop-dark.webp
- mobile-light.webp
- mobile-dark.webp
- tablet-light.webp
- tablet-dark.webp

Use the appropriate reference for the viewport and theme.

Do not substitute unrelated images.

Do not modify the official reference images without authorization.

Do not invent missing visual references.

Where a reference does not exist, derive a compatible design from the canonical design system and explicitly identify it as derived.

## 5. Visual Implementation Rules

Preserve the reference's:

- Layout composition.
- Element hierarchy.
- Branding.
- Color relationships.
- Typography.
- Glass surfaces.
- Buttons.
- Input fields.
- Card styling.
- Mascot placement.
- Background treatment.
- Spacing.
- Navigation structure.

Translate the reference into real, reusable, responsive frontend components.

Never use an entire page screenshot as the actual website background or as a substitute for functional UI.

Separate decorative illustrations from interactive elements.

All text, buttons, forms and navigation must be real accessible interface elements.

## 6. Asset Integrity

Use official assets located in docs/design/brand/ as design sources.

Do not generate replacement logos.

Do not substitute unrelated mascots.

Do not distort brand proportions.

During authorized implementation, prepare optimized runtime assets from the original sources.

Image formats (owner decision, 2026-12-05): store every raster image — runtime assets, design references and sources — as WebP (lossless for references and masters), and every icon as SVG. Convert supplied PNG, JPEG or AVIF files before adding them. Playwright screenshot baselines are the only PNG exception. `pnpm images` (part of `pnpm lint`) enforces this.

Do not expose documentation or unused design assets through the production application unnecessarily.

## 7. Responsive Architecture

Implement genuine responsive behavior.

Desktop references define desktop composition.

Mobile references define mobile composition.

Do not simply shrink desktop layouts.

Preserve readable typography, usable touch targets and accessible forms.

Decorative elements must never obscure functional controls.

## 8. Functional Integrity

Reference images define appearance, not backend capabilities.

Every interactive element must follow approved business requirements and API contracts.

Do not invent unsupported features.

Do not introduce unsupported social authentication providers.

Do not create separate User and Office authentication systems.

Do not publish fabricated statistics.

Do not display unavailable functionality as operational.

## 9. Visual Intensity

Use immersive branding for Welcome, Authentication and Onboarding.

Use controlled professional glass styling for Marketplace, Network and Profile pages.

Use focused, minimal operational styling for Messenger, AI, Payments and Administration.

Maintain one recognizable brand across all three experience levels.

## 10. Visual Verification

During authorized implementation:

- Render the actual page.
- Capture desktop and mobile screenshots.
- Test Light and Dark modes.
- Compare results with the corresponding reference images.
- Identify visual differences.
- Correct significant unintended differences.
- Validate functional controls.
- Validate accessibility.
- Validate responsive behavior.
- Validate performance.

A successful build does not prove visual correctness.

Do not claim visual validation without inspecting the rendered result.

## 11. Definition of Done

A page is complete only when:

- The correct reference images were inspected.
- The page specification was followed.
- The approved design tokens were used.
- Official brand assets were preserved.
- Functional requirements were satisfied.
- API integration follows approved contracts.
- Responsive layouts were verified.
- Accessibility was validated.
- Significant visual discrepancies were resolved or documented.
- Required tests were executed successfully.

## 12. Phase Authorization

This document does not authorize application implementation.

All implementation remains subject to repository governance and explicit phase authorization.

Do not start Phase B solely because design references or design specifications exist.
