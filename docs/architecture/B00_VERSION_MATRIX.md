# B-00 dependency and compatibility matrix

**Selected 2026-12-01 for local B-00 only.** Exact pins are recorded in package manifests and the workspace lockfile. The local runtime at selection is Node `22.22.2`, npm `10.9.7`, pnpm `11.14.0`. Node 22 is LTS, but patch/security updates should be applied before any release.

| Component | Selected | Reason and compatibility evidence |
| --- | --- | --- |
| Node.js | `22.22.2` local minimum | Existing runtime. [Node release policy](https://nodejs.org/en/about/previous-releases); current patch must be rechecked before release. |
| pnpm | `11.14.0` | Existing root pin and local binary; [pnpm compatibility](https://pnpm.io/installation) supports Node 22. |
| TypeScript | `5.9.3` | Stable 5.x, avoids 6.0 migration changes for initial B-00. npm version metadata checked. |
| Next.js | `16.4.6` | Active supported major, Node `>=20.9`, React `^19`; [installation](https://nextjs.org/docs/app/getting-started/installation), [support policy](https://nextjs.org/support-policy), npm peer/engine metadata checked. |
| React / React DOM | `19.3.1` / `19.3.1` | Matching pair, `react-dom` peer `^19.3.1`; [React 19.3 announcement](https://react.dev/blog/2026/09/09/react-19-3), npm metadata checked. |
| NestJS core/common/platform-express | `11.2.12` | Same major and exact patch; [Nest compatibility](https://docs.nestjs.com/faq/versions) supports Node 20+, RxJS 7.1+. Nest 12 CLI requires Node `22.22.3+`, above local patch. The platform adapter includes Express `5.2.1`; npm metadata checked. |
| Tailwind CSS / PostCSS adapter | `4.3.5` / `4.3.5` | Matching release line; used only by web foundation. |
| Express / Pino / RxJS | `5.2.1` / `10.4.0` / `7.8.2` | Nest adapter includes Express 5.2.1; direct type contract uses the same version. Pino provides redacted structured local logs. RxJS satisfies Nest peer `^7.1.0`. |
| Jest / ts-jest | `30.5.2` / `29.4.15` | `ts-jest` peers admit Jest 30 and TypeScript `<7`; npm metadata checked. |
| ESLint / typescript-eslint | `10.16.0` / `8.74.0` | ESLint 9 was deprecated at install; moved to supported 10. The TypeScript ESLint peer allows ESLint 10. |
| Prettier | `3.10.1` | Scoped format gate for Platform foundation files. |
| Playwright Test / axe-core Playwright | `1.65.2` / `4.14.1` | Added 2026-12-04 as `apps/web` dev dependencies for browser acceptance, WCAG and visual regression tests. Node `>=20` and `>=22.12.0` engines are met by Node 22.22. `@axe-core/playwright` peers `playwright-core >=1.0.0`. Neither package has an install script. Uses the locally installed Chromium revision 1255; no production bundle impact. |
| Socket.IO server / client / Redis adapter; Nest websockets | `4.8.3` / `4.8.3` / `8.3.0`; `@nestjs/websockets` and `@nestjs/platform-socket.io` `11.2.12` | Added 2026-12-08 for Messenger real time ([MA-DEC-022](DECISION_REGISTER_HY.md), development only). Nest packages match the core patch; server and client share a minor. `socket.io-client` pulls `ws` 8.21.3 (GHSA-37g9-w4hg-h9qr), forced to `8.23.1` by a `pnpm-workspace.yaml` override; `pnpm audit --prod` clean after the override. |

The first install halted because pnpm's strict build policy flagged the optional `@parcel/watcher` install script. The workspace explicitly denies that script; the JS fallback must be validated by build. Strict build checking stays enabled.

Package manager metadata was queried before install with `npm view` for Next, React, Nest, TypeScript, pnpm, Tailwind, Express, Jest and peers. Security advisories must be checked with the installed lockfile; version metadata alone is not a vulnerability audit. No provider, schema, or operational eligibility is selected here. The `apps/pre-launch` npm lockfile and runtime are independent.
