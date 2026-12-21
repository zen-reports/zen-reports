# Agent Rules

## Package Script Invariants

1. **Prefer Package Scripts for Verification**: Always check `package.json` for canonical verification scripts (`npm run typecheck`, `npm run lint`, `npm run build`, `npm run test:pw`) before running lower-level tool invocations directly.
2. **Typechecking Standard**: Use `npm run typecheck` (or package manager equivalent) for checking TypeScript types across the project, rather than running sub-config compilation commands (such as `npx tsc -p tsconfig.lib.json`), unless specifically tasked with testing library build output emit.
3. **Dead Code Hygiene**: Enforce clean dependencies and local bindings by running `npm run lint:unused`. Agents must eliminate any and all detected unused imports, variables, or functions to keep the codebase lean and warning-free.
4. **Spell Checking**: Ensure spelling accuracy across code, comments, documentation, and commit messages. Run `npm run spellcheck` (or `npm run lint` if integrated) and resolve all spell checker warnings before committing changes. Add domain-specific terms or valid identifiers to `cspell.json` if needed.
5. **Formatting**: Always check and enforce formatting via package scripts rather than direct tool calls (e.g., avoid invoking `npx prettier` directly). Run `npm run format` to automatically apply formatting fixes whenever changes are made across code, docs, or configs. Run `npm run format:check` if you need to verify formatting without modifying files.

6. **Build Verification**: Ensure packages build without errors or bundling issues. Run `npm run build` as part of the post-change verification sequence whenever modifying code or assets across packages.
7. **Multi-Format Linting (`npm run lint`)**: ESLint in this repo is configured to lint not only JavaScript/TypeScript code, but also Markdown (`.md`) and JSON (`.json`) files. Whenever modifying code, markdown docs, or JSON configs, always run `npm run lint` to enforce formatting, syntax, link rules, and CSpell standards across all supported file types.

## JSDoc Documentation Requirements

1. **Strict JSDoc for New or Updated Functions**: Every newly added or updated named full-body function must have a JSDoc comment block directly above it. The JSDoc must at minimum include:
   - `@param <name> - <description>` for every function parameter (match parameter order; describe type and purpose).
   - `@returns <description>` for the return value (use `@returns {void}` for functions that return nothing).
   - A concise one-line summary of what the function does.
     Apply this to named function declarations, named arrow-function bindings, class methods, and exported helpers. Update existing JSDoc whenever a function's parameters or return type change.
2. **Inline Callbacks**: Inline callbacks (anonymous arrow functions passed directly as arguments or props, e.g. `onClick={() => ...}`) do NOT require strict JSDoc. They may carry a single-line description (plain comment or JSDoc summary) only if needed; `@param`/`@returns` tags are not required.

## Test Execution Invariants

1. **Framework Standard**: Playwright tests live in `@zen-reports/zen-reporter-playwright` (`npm run test:pw` / `npx playwright test`), in the UI dashboard browser e2e suite `packages/ui/e2e` (`npm run test:ui:e2e` / `npx playwright test`), and Vitest unit tests live in per-package `tests/` directories: `@zen-reports/zen-core` (`npm run test:core`), `@zen-reports/zen-runtime` (`npm run test:runtime`), `@zen-reports/zen-cli` (`npm run test:cli`), `@zen-reports/zen-ui` (`npm run test:ui`), and `@zen-reports/zen-reporter-vitest` (`npm run test:vt`). Do not invoke or attempt to configure other test runners such as `jest`.
2. **Targeted Test Execution Only When Relevant**: When authoring or modifying code/tests, execute only the directly relevant spec or targeted test cases rather than the entire test suite. Run:
   - Playwright spec file: `npx playwright test <path/to/spec-file.spec.ts>`
   - Playwright targeted tests: `npx playwright test -g "<pattern-or-tag>"`
   - Core Vitest test file: `npm exec -w @zen-reports/zen-core -- vitest run <path/to/test-file.test.ts>`
   - Runtime Vitest test file: `npm exec -w @zen-reports/zen-runtime -- vitest run <path/to/test-file.test.ts>`
   - CLI Vitest test file: `npm exec -w @zen-reports/zen-cli -- vitest run <path/to/test-file.test.ts>`
   - Reporter Vitest test file: `npm exec -w @zen-reports/zen-reporter-vitest -- vitest run <path/to/test-file.test.ts>`
   - UI Vitest test file: `npm exec -w @zen-reports/zen-ui -- vitest run <path/to/test-file.test.tsx>`
   - UI Playwright e2e spec file: `npm exec -w @zen-reports/zen-ui -- playwright test <path/to/spec-file.spec.ts>`
     Do not run Playwright tests for changes scoped to Vitest packages, and do not run Vitest tests for changes scoped to `@zen-reports/zen-reporter-playwright`. Do not execute unrelated test specs (such as `packages/reporter-playwright/tests/config.spec.ts`) during verification of unrelated features or UI changes.
3. **Intentional Test Failures**: When running the full reporter suite via `npm run test:pw` (i.e., `npx playwright test` inside `packages/reporter-playwright`), certain tests are intentionally designed to fail, time out, or flake to generate realistic failure fixtures for the reporter output. Do not attempt to fix or alter intentionally failing tests unless explicitly instructed.
4. **No Full-Suite Verification**: Never run the full reporter test suite (`npm run test:pw`, i.e., `npx playwright test` inside `packages/reporter-playwright` without arguments) as a pre-change baseline or post-change verification step. Because intentional failures exist and run times are substantial, always rely on targeted tests (only when modifying relevant tests) and static checks (`npm run typecheck`, `npm run lint`, `npm run lint:unused`, `npm run build`, `npm run format`, `npm run spellcheck`).

5. **UI E2e Locators**: In `packages/ui/e2e`, prefer role, accessible-name, and visible-text locators. Add a stable `data-testid` attribute (such as `test-run-info`, `status-value-*`, or `sidebar-collapse`) only when the element has no stable accessible name, and never rely on brittle CSS class or XPath selectors.

## Commit Conventions

1. **Conventional Commits with Scope**: Whenever asked to commit changes, use a detailed [Conventional Commits](https://www.conventionalcommits.org/) message with a clean scope whenever possible (e.g., `feat(reporter-vitest): ...`, `fix(ui): ...`, `docs(agents): ...`), including a concise body summarizing the key changes.
2. **CodeGraph Index Sync (Mandatory Pre-Commit Check)**: CodeGraph indexes must be updated incrementally after code changes. Before creating any commit that touches code, always run `codegraph sync --quiet` to incrementally update the knowledge graph index in `.codegraph/` so the index reflects the state about to be committed. Skip this step only when the repository has no `.codegraph/` directory or the changes are docs-only.

<!-- CODEGRAPH_START -->

## CodeGraph

In repositories indexed by CodeGraph (a `.codegraph/` directory exists at the repo root), reach for it BEFORE grep/find or reading files when you need to understand or locate code:

- **MCP tool** (when available): `codegraph_explore` answers most code questions in one call — the relevant symbols' verbatim source plus the call paths between them, including dynamic-dispatch hops grep can't follow. Name a file or symbol in the query to read its current line-numbered source. If it's listed but deferred, load it by name via tool search.
- **Shell** (always works): `codegraph explore "<symbol names or question>"` prints the same output.

If there is no `.codegraph/` directory, skip CodeGraph entirely — indexing is the user's decision.
<!-- CODEGRAPH_END -->
