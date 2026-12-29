# `@zen-reports/zen-ui` — Interactive Report Dashboard

> Package: `packages/ui` · Deps: `@zen-reports/zen-core` · Build: Vite (single-file HTML bundle)

The React dashboard that renders Zen Reports' interactive HTML report. It ships as a **self-contained single-file `dist/index.html`** bundle: all JavaScript, CSS, and the report/history datasets are inlined, so the generated report works offline with zero dependencies.

---

## Entry & Build

```text
packages/ui/
├── index.html              # Vite HTML entry
├── vite.config.ts          # Single-file bundling config
├── vitest.config.ts        # Vitest unit test config (jsdom environment, @ → src alias)
├── playwright.config.ts    # Playwright e2e config (two dev-server webServers + fixture reports)
├── tests/                  # Vitest unit tests (hooks, tab sections, charts, modals, shared components, clipboard util)
├── e2e/                    # Playwright e2e specs (offline + server-mode) and fixture reports
├── src/
│   ├── main.tsx            # React application entry point
│   ├── App.tsx             # Root component: theme loading, version header & tab routing
│   ├── app.css             # Design system CSS (theme palettes, WCAG tokens, dark mode)
│   ├── vite-env.d.ts
│   ├── assets/
│   ├── hooks/
│   │   ├── useKeyboardShortcuts.ts   # Global keyboard shortcut handling
│   │   └── useNotifications.ts       # Notification center state management & preferences sync
│   └── utils/
│       └── clipboard.ts              # Clipboard copy helper
```

```bash
npm run dev   -w @zen-reports/zen-ui   # Vite dev server (serves live report data)
npm run build -w @zen-reports/zen-ui   # single-file Vite build (data-free template)
npm run test  -w @zen-reports/zen-ui   # run the UI Vitest unit tests (root: `npm run test:ui`)
npm run test:e2e -w @zen-reports/zen-ui # run the UI Playwright e2e suite (root: `npm run test:ui:e2e`)
```

### Dev Server

During `npm run dev`, Vite middleware serves live report data from `ZEN_REPORT_DIR` (default: `packages/reporter-playwright/zen-report`). Root scripts override this per reporter (for example, `dev:vitest` points at `packages/reporter-vitest/zen-report`).

| Endpoint             | Purpose                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `report.json`        | Current test run report data                                                                                                   |
| `history.json`       | Historical run summaries                                                                                                       |
| `attachments/`       | Test attachments (images, text, traces)                                                                                        |
| `zen-config.json`    | Served from the parent project directory so the Config Generator can fall back to `zen.config.ts`/`.js` before a report exists |
| `/api/runs`          | Historical run lookups                                                                                                         |
| `/api/tests/:testId` | Historical test detail lookups                                                                                                 |

### Template Build

`npm run build` outputs a data-free single-file HTML bundle using `vite-plugin-singlefile`, along with bundled third-party licenses in `dist/THIRD_PARTY_LICENSES.txt`.

During their own `build:template` step, reporter packages copy this bundle into their `dist/` directory and inject `report.json` and `history.json` into a `<script id="report-data">` tag when generating a report.

### Unit Tests

`tests/` holds Vitest unit tests (jsdom + Testing Library). `vitest.config.ts` maps the `@` alias to `src/` so tests import components exactly as app code does.

| Area                | Covered Components / Modules                                                                                                                                                                                                                    |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Root**            | `App`                                                                                                                                                                                                                                           |
| **Hooks**           | `useDashboardData`, `usePagination`, `useKeyboardShortcuts`, `useNotifications`                                                                                                                                                                 |
| **Tab Sections**    | `Overview`, `FailuresSection`, `FilesSection`, `HistorySection`, `InsightsSection`, `ProjectsSection`, `SuitesSection`, `TrendsSection`                                                                                                         |
| **Trend Charts**    | `DurationTrend`, `PassRateTrend`, `StepCategoryChart`, `TrendTick`                                                                                                                                                                              |
| **Modals & Header** | `BaseModal`, `ConfigGeneratorModal`, `HeaderRunSwitcher`, `RunSwitcherModal`, `NotificationCenterModal`                                                                                                                                         |
| **Test Detail**     | `TestCaseCard`, `TestCaseDetail`, `TestErrorAlert`, `TestStdOutput`, `TestAttachments`, `StepItem`, `AttemptTabSelector`, `UniversalPreviewModal`                                                                                               |
| **Suite Tree**      | `SuiteView`, `TestSuiteNode`                                                                                                                                                                                                                    |
| **Shared UI**       | `Kbd`, `InfoTooltip`, `SearchInput`, `DropdownSelect`, `MultiSelectFilter`, `DateFilterControl`, `DatePicker`, `DataTable`/`ExportCsvButton`, `StatusPill`, `StatusCountBadge`, `PassRateBadge`, `StatCard`, `Toast`, `CurrentRunMissingNotice` |
| **Visual Diff**     | `VisualDiffViewer`                                                                                                                                                                                                                              |
| **Utilities**       | `clipboard` (uses only `navigator.clipboard.writeText`; resolves `false` when unavailable or rejected)                                                                                                                                          |

### E2E Tests

`e2e/` holds the Playwright browser e2e suite. `playwright.config.ts` starts one Vite dev server per fixture and maps the two specs to dedicated `chromium` / `chromium-server` projects. Locators prefer roles, accessible names, and visible text; stable `data-testid` attributes (e.g. `test-run-info`, `status-value-*`, `sidebar-collapse`, `execution-environment`) are exposed only where an element has no stable accessible name.

| Spec                  | Project           | Port | Fixture                                                                                   | Coverage                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------- | ----------------- | ---- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dashboard.spec.ts`   | `chromium`        | 4499 | `e2e/fixtures/fixture-report`                                                             | Single `report.json` (no history): overview rendering, result breakdown stats (execution-environment pill, test environment label), failure deep-dive (error message, stack trace, code snippet, stdout/stderr), notification banner & center (unread badge, mark-all-read), keyboard shortcuts (tabs, sidebar, search, expand-all, notifications), dark-mode & theme persistence, file-search filtering, attachment previews (image, text, missing-file fallback), responsive sidebar (<1024px), offline History/Insights notices. |
| `server-mode.spec.ts` | `chromium-server` | 4500 | `e2e/fixtures/fixture-report-server` (temp copy at `packages/ui/.tmp-e2e-server-fixture`) | Matching `report.json` + `history.json` + `history.db` (two deterministic runs): run history table, header quick switcher (click, `Q`/`1`/`L`), deep-linking to a historical run on first paint, not-found state & recovery, run switcher modal (`/` and `Escape`), Insights tab (`Flaky Tests`, `Regressions`, `Slowest Tests`).                                                                                                                                                                                                   |

> Regenerate the server fixture database with `node packages/ui/e2e/fixtures/fixture-report-server/generate-history-db.mjs`. When editing its `report.json`, keep the script's older-run literal in sync (the script throws if the file + title case list drifts).

---

## Tab Layout & Component Tree

```text
src/components/
├── dashboard/         # Overview tab (hero summary, pass-rate ring, speed/parallelism/worker cards)
├── failures/          # Failures tab (searchable, grouped failure lists with trace & error details)
├── files/             # Spec Files tab (per-file summaries and metrics)
├── history/           # History tab (runs audit log, file/test history breakdowns, guides)
├── insights/          # Insights tab (flaky, regression, and slowest tests tables + CSV export, guides)
├── layout/            # Navigation & app chrome (sidebar, header, theme controls, config generator, app modals, notifications)
├── pagination/        # Centralized pagination controls and `usePagination` hook
├── projects/          # Projects tab (overview/detail cards, bar/coverage/latency/flaky charts, guides)
├── suites/            # Suites tab (expandable suite tree view)
├── trends/            # Quality & duration trends tab (pass rate, duration, step-category charts & guides)
│   └── step-category/ # Recharts stacked bar chart (normalized & count views)
├── visual-regression/ # Visual regression diff viewer (side-by-side, slider, highlight modes)
└── shared/            # Cross-tab shared UI primitives (modals, dropdowns, filters, tables, badges, banners, toast)
    └── test-case-detail/ # Decomposed Test Case Detail modal (errors, steps, stdout/stderr, attachments, previews)
```

---

The report carries a `runner` field (`'playwright'` | `'vitest'`) on the test run. The **Test Run Info** strip in the hero area of the Overview tab is two rows: the primary row shows the run's duration, project, file, and test counts plus the `testEnvironment` label (when present in the run summary), and the muted secondary row shows the worker count, the runner name and version, and the operating system. The header additionally shows an execution environment chip (cloud icon for `CI`, monitor icon for local) when the run summary carries an `executionEnvironment` value. The Config Generator modal is runner-aware: its title reads `Vitest Config Generator` or `Playwright Config Generator`, and the generated snippet targets `vitest.config.{ts,js}` or `playwright.config.{ts,js}` accordingly. When remote history mode is selected, the modal renders the `serverUrl`, `apiKey`, and `projectId` fields as read-only `process.env.*` reference inputs (`ZEN_SERVER_URL`, `ZEN_SERVER_API_KEY`, `ZEN_PROJECT_ID`) and emits those references into the generated snippet instead of user-typed values.

The sidebar subtitle ("Beautiful Test Reports") and browser tab title (`Zen Reports — Test Results`) are constant across runners, and everything else in the dashboard is runner-agnostic.

---

## Responsive Layout

The dashboard adapts to different screen sizes with responsive breakpoints throughout the UI:

- **Sidebar behavior**: The sidebar starts collapsed (icons-only) on viewports narrower than 1024px (Tailwind's `lg` breakpoint) to maximize content width on mobile and tablet devices. Users can manually toggle the sidebar using the collapse button or the `\` keyboard shortcut. The sidebar state is not persisted across page reloads — it always initializes based on viewport width.
- **Responsive grids and tables**: Content sections use Tailwind's responsive breakpoints (`sm`, `md`, `lg`) to adapt layouts for different screen sizes. Grids stack vertically on smaller screens, and tables become horizontally scrollable when needed.
- **Touch-friendly controls**: Interactive elements maintain adequate touch target sizes across all breakpoints.

The responsive behavior ensures the dashboard remains usable and visually balanced from mobile phones (375px) up to large desktop monitors (1920px+).

---

## Data Sources

- **Local (offline) mode:** `report.json` + `history.json` datasets inlined by the reporter into the single HTML file. All analytics are computed client-side using `@zen-reports/zen-core` utilities.
- **Remote (server) mode:** heavy per-test details (steps, stdout/stderr, stack traces, attachment URLs) are lazy-loaded from [`@zen-reports/zen-server`](https://github.com/zen-reports/zen-server) (`GET /api/v1/runs/:runId/tests/:testId`), an optional standalone service with an FSL-1.1-MIT license.

Shared styling, status colors, and KPI math all come from [`@zen-reports/zen-core`](core.md) (`theme.ts`, `statsUtils.ts`, etc.).
