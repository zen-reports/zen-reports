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

- **Dev server**: during `npm run dev`, middleware serves live data from the directory named by `ZEN_REPORT_DIR` (default `packages/reporter-playwright/zen-report`; root scripts set it per reporter, e.g. `dev:vitest` points at `packages/reporter-vitest/zen-report`): `report.json`, `history.json`, `zen-config.json`, `attachments/`, plus `/api/runs` and `/api/tests/:testId` for historical run and test detail lookups. The `zen-config.json` endpoint (served from the project directory, the parent of `ZEN_REPORT_DIR`) backs the Config Generator's fallback so it can reflect the project's `zen.config.ts`/`.js` values even when no report has been generated yet.
- **Template build**: `npm run build` emits the data-free single-file bundle (single-file inlining via `vite-plugin-singlefile`, with bundled third-party licenses written to `dist/THIRD_PARTY_LICENSES.txt`). The **reporter** packages copy this template into their own `dist/` (`build:template`) and inline `report.json` / `history.json` into a `<script id="report-data">` tag when generating a report.
- **Unit tests**: `tests/` holds Vitest unit tests (jsdom + Testing Library) covering the root `App` component; the `useDashboardData`, `usePagination`, `useKeyboardShortcuts`, and `useNotifications` hooks; the tab section components (`Overview`, `FailuresSection`, `FilesSection`, `HistorySection`, `InsightsSection`, `ProjectsSection`, `SuitesSection`, and `TrendsSection`); the trend charts (`DurationTrend`, `PassRateTrend`, `StepCategoryChart`, and `TrendTick`); the modals and header controls (`BaseModal`, `ConfigGeneratorModal`, `HeaderRunSwitcher`, `RunSwitcherModal`, and `NotificationCenterModal`); the Test Case Detail components (`TestCaseCard`, `TestCaseDetail`, `TestErrorAlert`, `TestStdOutput`, `TestAttachments`, `StepItem`, `AttemptTabSelector`, and `UniversalPreviewModal`); the suite tree components (`SuiteView` and `TestSuiteNode`); the shared UI components (`Kbd`, `InfoTooltip`, `SearchInput`, `MultiSelectFilter`, `DateFilterControl`, `DatePicker`, `DataTable`/`ExportCsvButton`, `StatusPill`, `StatusCountBadge`, `PassRateBadge`, `StatCard`, `Toast`, and `CurrentRunMissingNotice`); the visual-regression `VisualDiffViewer`; and the `clipboard` utility, which uses only the async Clipboard API (`navigator.clipboard.writeText`) and resolves `false` when that API is unavailable or rejects. `vitest.config.ts` maps the `@` alias to `src/` so tests import components exactly as app code does.
- **E2e tests**: `e2e/` holds the Playwright browser e2e suite, split into two specs driven by two committed fixture reports. `dashboard.spec.ts` runs against the offline fixture in `e2e/fixtures/fixture-report` (a single `report.json` with no history data) and covers overview rendering, the result breakdown stats (including the execution-environment pill and test environment label), failure deep-dive details (error message, stack trace, code snippet, stdout/stderr), the notification banner and notification center (unread badge, mark-all-read), keyboard shortcuts (tab selection, sidebar toggle, search focus, expand-all, notification center), dark-mode and theme persistence across reloads, file-search filtering, attachment previews (image, text, and missing-file fallback), responsive sidebar behavior (collapsed on viewports narrower than 1024px), and the offline History/Insights notices. `server-mode.spec.ts` runs against `e2e/fixtures/fixture-report-server`, which carries a matching `report.json` (identical to the offline fixture apart from the failing test's attachment bodies) plus a `history.json` and `history.db` produced by `generate-history-db.mjs` (two deterministic fixture runs, one older than the fixture's latest run); regenerate with `node packages/ui/e2e/fixtures/fixture-report-server/generate-history-db.mjs` — when editing that fixture's `report.json`, keep the script's older-run literal in sync with it; the script throws if the case list (file + title) has drifted. It covers the run history table, run switching from the header quick switcher (click and `Q`/`1`/`L` keyboard shortcuts), deep-linking to a historical run on first paint, the not-found state and recovery, the full run switcher modal (`/` and `Escape`), and the Insights tab (`Flaky Tests`, `Regressions`, and `Slowest Tests` sections). `playwright.config.ts` starts one vite dev server per fixture — port 4499 for the offline fixture and port 4500 for the server fixture, whose `ZEN_REPORT_DIR` points at a temp copy of the committed fixture at `packages/ui/.tmp-e2e-server-fixture`, re-copied from the committed directory when the config loads — and maps the two specs to dedicated `chromium` / `chromium-server` projects, so the specs drive the real dashboard over HTTP against fixture data. Locators prefer roles, accessible names, and visible text; stable `data-testid` attributes (such as `test-run-info`, `status-value-*`, `sidebar-collapse`, and `execution-environment`) are exposed on components without a stable accessible name.

---

## Tab Layout & Component Tree

```text
src/components/
├── dashboard/             # Overview tab
│   ├── Overview.tsx                    # Main Overview layout
│   ├── TestResultsHero.tsx             # Header summary metrics, test environment & run metadata strip
│   ├── PassRateRing.tsx                # Radial pass rate chart (dual-tone clean/flaky arcs)
│   ├── TestSpeedConsistencyCard.tsx    # Test execution speed & outlier consistency
│   ├── ParallelSpeedupCard.tsx         # Parallel execution acceleration & time saved
│   └── WorkerUtilizationCard.tsx       # Worker active execution vs idle bottleneck wait
├── failures/              # Failures tab
│   ├── FailuresSection.tsx             # Failure view with search & grouping
│   └── FailureList.tsx                # Failure lists with trace & error details
├── files/                 # Spec Files tab
│   ├── FilesSection.tsx
│   ├── FileSummary.tsx
│   └── FileMetricsSection.tsx
├── history/               # History tab
│   ├── HistorySection.tsx              # Main History tab container
│   ├── HistoryRunsTableSection.tsx     # Test runs audit log table
│   ├── HistoryFileSection.tsx          # Spec files execution history breakdown
│   ├── HistoryTestSection.tsx          # Individual test case history breakdown
│   └── HistoryGuides.tsx               # Interactive guide modals
├── insights/              # Insights tab
│   ├── InsightsSection.tsx
│   ├── FlakyTestsTableSection.tsx      # Paginated flaky tests table + CSV export
│   ├── RegressionsTableSection.tsx     # Paginated regressions table + CSV export
│   ├── SlowestTestsTableSection.tsx    # Paginated slowest tests table + CSV export
│   └── InsightsGuides.tsx
├── layout/                # Navigation & app chrome
│   ├── Sidebar.tsx
│   ├── Header.tsx                      # Top bar: breadcrumb, run metadata, executor & execution-environment chips, theme controls
│   ├── HeaderRunSwitcher.tsx           # Header run switcher dropdown
│   ├── ThemeControls.tsx               # Theme selector & dark mode toggle
│   ├── ConfigGeneratorModal.tsx        # Interactive runner-aware config generator (Playwright or Vitest)
│   ├── ConfigGeneratorHistorySection.tsx # Extracted History settings section for ConfigGeneratorModal
│   ├── ConfigGeneratorPreview.tsx      # Extracted TS/JS syntax-highlighted preview for ConfigGeneratorModal
│   ├── configGeneratorHelpers.tsx      # Extracted config generator types, env constants & small UI helpers
│   ├── AppModals.tsx                   # Top-level modal dialogs mounted by App.tsx
│   └── NotificationCenterModal.tsx     # Centralized notification & alert center modal
├── pagination/            # Centralized pagination
│   ├── PaginationFooter.tsx
│   ├── PageSizeControl.tsx
│   └── usePagination.ts
├── projects/              # Projects tab
│   ├── ProjectsSection.tsx
│   ├── ProjectsOverviewCards.tsx
│   ├── ProjectDetailCards.tsx
│   ├── ProjectBarCharts.tsx
│   ├── ProjectVolumeCoverageChart.tsx
│   ├── ProjectLatencySpreadChart.tsx
│   ├── ProjectFlakyRateChart.tsx
│   └── ProjectsGuides.tsx
├── suites/                # Suites tab (tree view)
│   ├── SuitesSection.tsx
│   ├── SuiteView.tsx
│   └── TestSuiteNode.tsx
├── trends/                # Quality & duration trends tab
│   ├── TrendsSection.tsx
│   ├── PassRateTrend.tsx               # Pass rate trend chart & historical data table
│   ├── DurationTrend.tsx               # Sequential effort duration chart & data table
│   ├── StepCategoryTrend.tsx           # Step category composition & data table
│   ├── TrendTick.tsx                   # SVG trend tick renderer & timestamp parser
│   ├── TrendsGuides.tsx                # Contextual modal guides for all 3 trend charts
│   └── step-category/
│       └── StepCategoryChart.tsx       # Recharts stacked bar chart (normalized & count views)
├── visual-regression/     # Visual regression diff viewer
│   ├── VisualDiffViewer.tsx            # Main diff modal / container
│   ├── SideBySideViewer.tsx
│   ├── ImageSliderViewer.tsx
│   ├── DiffHighlightViewer.tsx
│   └── ViewModeSelector.tsx
└── shared/                # Cross-tab shared components
    ├── test-case-detail/               # Decomposed Test Case Detail modal
    │   ├── TestErrorAlert.tsx
    │   ├── StepItem.tsx
    │   ├── TestStdOutput.tsx
    │   ├── TestAttachments.tsx
    │   ├── UniversalPreviewModal.tsx
    │   ├── previewItems.ts             # Attachment classification & preview item builder helpers
    │   ├── AttemptTabSelector.tsx
    │   └── AttemptView.ts              # Attempt normalization & attachment helpers
    ├── BaseModal.tsx, CurrentRunMissingNotice.tsx, DataTable.tsx, DateFilterControl.tsx, DatePicker.tsx, Kbd.tsx
    ├── GuideModal.tsx, LearnMoreButton.tsx, ShortcutsModal.tsx, InfoTooltip.tsx, StatusPill.tsx
    ├── SearchInput.tsx, MultiSelectFilter.tsx, TagCloudModal.tsx
    ├── StatCard.tsx, PassRateBadge.tsx, StatusCountBadge.tsx, TestCaseCard.tsx
    ├── TestCaseDetail.tsx, RunSwitcherModal.tsx, ProjectFilterDropdown.tsx, Toast.tsx
    ├── BackToTopButton.tsx, HistoryDisabledBanner.tsx, OfflineHistoryNotice.tsx, NotificationsBanner.tsx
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
