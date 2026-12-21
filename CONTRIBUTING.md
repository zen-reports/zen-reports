# Contributing

Zen Reports is an npm workspaces monorepo — all runtime code lives under `packages/` (`core`, `runtime`, `cli`, `ui`, `reporter-playwright`, `reporter-vitest`).

> **Note on `@zen-reports/zen-server`**: The backend ingestion service is maintained in a separate repository ([zen-reports/zen-server](https://github.com/zen-reports/zen-server)) under the restrictive Functional Source License ([FSL-1.1-MIT](https://github.com/zen-reports/zen-server/blob/main/LICENSE)). See [docs/architecture.md](docs/architecture.md) and the [zen-server README](https://github.com/zen-reports/zen-server#readme) for details.

## Prerequisites

- Node.js >= 24 (see `engines` in the root `package.json`)
- npm (the repo uses npm workspaces and `package-lock.json`)

## Setup (fresh clone)

```bash
git clone https://github.com/zen-reports/zen-reports.git
cd zen-reports
npm install
npm run build

# Install Playwright browsers
npx playwright install
```

`npm run build` bootstraps every package in the correct dependency order:

```text
core → runtime → cli → ui → reporter:playwright → reporter:vitest
```

### Why the build order matters

All package `dist/` folders are gitignored, and build dependencies flow as follows:

1. `packages/runtime` depends on `@zen-reports/zen-core` and holds the shared Node-side logic (config resolution, history engine, report launching).
2. `packages/cli` depends on `@zen-reports/zen-core` and `@zen-reports/zen-runtime`.
3. `packages/ui` depends on `@zen-reports/zen-core` and uses `@zen-reports/zen-runtime` in dev mode for local API endpoints.
4. `packages/reporter-playwright` depends on `@zen-reports/zen-core` and `@zen-reports/zen-runtime`, and copies the built UI bundle (`packages/ui/dist/index.html` + `favicon-*.svg`) into its own `dist/` as the self-contained report template.
5. `packages/reporter-vitest` depends on `@zen-reports/zen-core` and `@zen-reports/zen-runtime`, and copies the same built UI bundle into its own `dist/` as the self-contained report template.

The root `build` script resolves this by building in order: `core → runtime → cli → ui → reporter:playwright → reporter:vitest`. If you ever build packages individually, follow this order. See [docs/architecture.md](docs/architecture.md) for the full dependency graph.

## Scripts

| Script                                                                                                                    | Purpose                                                                                                                  |
| :------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------- |
| `npm run build`                                                                                                           | Full monorepo build in correct fresh-clone order                                                                         |
| `npm run dev` / `npm run dev:vitest`                                                                                      | Builds `core` + `runtime`, then starts the UI dev server pointed at the Playwright or Vitest reporter's report directory |
| `npm run build:core` / `build:runtime` / `build:cli` / `build:ui` / `build:reporter:playwright` / `build:reporter:vitest` | Individual package builds                                                                                                |
| `npm run show` / `npm run show:vitest`                                                                                    | Builds `runtime` + `cli` and serves the Playwright or Vitest reporter's latest report locally                            |
| `npm run test:vt` / `test:core` / `test:runtime` / `test:cli` / `test:ui`                                                 | Vitest unit test suites for the reporter, core, runtime, CLI, and UI packages                                            |
| `npm run test:ui:e2e`                                                                                                     | Playwright browser e2e suite for the UI dashboard (fixtures in `packages/ui/e2e/fixtures/fixture-report`)                |
| `npm run test:all`                                                                                                        | Runs Vitest unit suites in parallel, followed by `test:ui:e2e` and `test:pw`                                             |
| `npm run typecheck`                                                                                                       | Type-check all packages + the test suite                                                                                 |
| `npm run lint` / `npm run lint:unused`                                                                                    | ESLint + unused local/parameter checks                                                                                   |
| `npm run format` / `npm run format:check`                                                                                 | Prettier write / verify                                                                                                  |
| `npm run spellcheck`                                                                                                      | cspell across code, docs, and comments                                                                                   |

Prefer these package scripts over invoking `tsc`/`vite`/`prettier` directly.

## Development server

`npm run dev` (Playwright) and `npm run dev:vitest` (Vitest) serve the UI dev server. They build `core` + `runtime` first, then start the UI dev server with `ZEN_REPORT_DIR` pointed at the matching reporter's report directory (`packages/reporter-playwright/zen-report` or `packages/reporter-vitest/zen-report`); the dev middleware serves `report.json`, `history.json`, `attachments/`, and the `/api/runs` and `/api/tests/:testId` history endpoints from that directory. Generate a report first by running `npm run test:pw` (Playwright specs) or `npm run test:vt` (Vitest unit specs).

## Testing

- The repo's own Playwright test suite lives in `packages/reporter-playwright/tests/`.
- ⚠️ Some tests **intentionally** fail or time out to produce realistic failure fixtures for the reporter output. Do not attempt to "fix" them.
- Vitest unit tests live in each package's `tests/` directory and run via `npm run test:core`, `test:runtime`, `test:cli`, `test:ui`, or `test:vt`.
- The UI dashboard's browser e2e suite lives in `packages/ui/e2e/` and runs via `npm run test:ui:e2e` (Playwright). Its `playwright.config.ts` starts the vite dev server as a `webServer` pointed at the committed fixture report in `packages/ui/e2e/fixtures/fixture-report`.
