# Coverage Thresholds

TABBIN uses Vitest coverage thresholds to detect test coverage regressions
before they reach `develop`. The configuration lives in
`vitest.ci.config.ts` and is enforced by the `coverage` job in
`.github/workflows/ci.yml`.

## Reproducing the CI coverage job

Use the same telemetry settings as `.github/workflows/ci.yml` when reproducing
its result locally:

```sh
FLAKE_REPORT_PATH=test-results/flake-coverage.json FLAKE_SUITE=coverage bun run test:coverage
```

These settings enable the custom Vitest runner and reporter. Their executed
telemetry code contributes to coverage, so the plain local command can report
slightly different totals. Keep the thresholds and covered source unchanged;
add tests for the relevant behavior. Run this gate and `quality:check` in
sequence because their temporary fixtures and reserved ports are shared.
See [flaky test diagnostics](flaky-tests.md) for the report format.

## Design decisions

### CI-only, not in `quality:check`

Coverage runs only in CI (`bun run test:coverage`), not in the local
`bun run quality:check` gate. Rationale:

- `quality:check` already runs the full test suite (~18 s). Adding coverage
  would add ~27 s (total ~45 s), making the pre-commit cycle noticeably
  slower.
- Coverage thresholds guard long-term trends, not individual commits.
  Running them in CI is sufficient for that purpose.
- Developers who want local coverage can still run `bun run test:coverage`
  on demand.

### Global floor

The global threshold is set below current coverage to allow normal
fluctuation while catching significant erosion:

| Metric     | Threshold | Baseline |
| ---------- | --------- | -------- |
| Statements | 90 %      | ~97 %    |
| Branches   | 85 %      | ~92 %    |
| Functions  | 90 %      | ~98 %    |
| Lines      | 90 %      | ~97 %    |

### Per-glob thresholds for critical domains

Important areas have tighter per-glob thresholds so a drop in those areas
is detected even when global coverage stays above the floor:

| Area                                                    | Stmts | Branches | Funcs | Lines |
| ------------------------------------------------------- | ----- | -------- | ----- | ----- |
| `src/lib/storage/**`                                    | 95    | 88       | 90    | 95    |
| `src/lib/background/**`                                 | 95    | 90       | 95    | 95    |
| `src/features/options/lib/import-export/**`             | 95    | 90       | 95    | 95    |
| `src/features/ai-chat/lib/**`                           | 95    | 85       | 95    | 95    |
| `src/features/i18n/**`                                  | 90    | 75       | 95    | 90    |
| `src/contexts/saved-tabs/domain/**`                     | 92    | 85       | 95    | 92    |
| `src/contexts/saved-tabs/application/**`                | 93    | 86       | 94    | 93    |
| `src/contexts/saved-tabs/infrastructure/persistence/**` | 87    | 86       | 89    | 87    |
| `src/contexts/saved-tabs/presentation/**`               | 87    | 79       | 87    | 87    |

The four Saved Tabs Context rows were added in #1207, calibrated a few
points below the full-denominator baseline measured there (see the
config comments in `vitest.ci.config.ts`). With the explicit
denominator the global baseline is 92.8 statements / 86.8 branches /
92.6 functions / 92.8 lines over 811 files — lower than the old
imported-only ~97 % because unimported files now count, while every
floor above is unchanged or new.

### Calibration

Thresholds were calibrated from the coverage baseline measured in #679.
Each per-glob threshold is set a few percentage points below the area's
current coverage to give a small buffer. When coverage improves, the
thresholds should be revisited and raised.

## Denominator and migration contract (#1207)

Since #1207 the denominator is explicit: `coverage.include` is
`src/**/*.{ts,tsx}`, so every production file counts even when no test
imports it yet. A newly added or moved module therefore cannot silently
escape coverage. Files leave the denominator only through
`coverage.exclude`, and every exclusion is classified with a reason in
`tools/scripts/ci-contract/coverage.ts`:

- Path-shaped exclusions must match at least one file. A path pattern
  that matches nothing is dead — three exclusions
  (`constants/defaultColors.ts`, `entrypoints/options/main.tsx`,
  `lib/storybook/**`) were dead for this reason (missing `src/` prefix)
  until #1207 fixed them, and `src/components/storybook/**` was removed
  because its directory no longer exists.
- Extension-class patterns (`**/*.<ext>`) and the `.worktrees` guard are
  defensive and may match nothing in a given checkout.
- Production code under `src/contexts/**` must stay in the denominator;
  only `*.fixture.*` test fixtures may leave it there.

The independent contract CLI guards test detection and the other fixed-path
gates. Run it without starting the test suite:

```sh
bun run verify:vitest-ci-contract
```

The CLI is called by both the existing Lint & Type Check job and
`quality:check`. It exits nonzero on diagnostics, including when the
contract's own test is excluded from the node project. Its modules live
under `tools/scripts/ci-contract/`: repository I/O loads the config
and scans the inventory once; discovery, coverage and fixed-gate
validators return typed diagnostics. Add future policy checks to the
corresponding validator, not the Vitest runner. Diagnostics include a
stable code and repository path, for example
`[test-undetected] tools/scripts/vitest-ci-contract.test.ts`.
Use `--root` with an isolated fixture to verify negative cases.
The CLI prints its elapsed time on success. The stronger migration
coverage, actual Vitest discovery and workflow/performance semantics
remain tracked in #1212–#1215.

The contract checks:

- Every `*.test.ts(x)` file under `src/` and `tools/` (plus
  root-level test files) is detected by exactly one Vitest project
  (`node` or `dom`); duplicates, undetected files and `.test.tsx` files
  assigned to the node environment fail the contract. Fictional
  migration fixtures in the test prove the classifier flags each case.
- Literal include paths in the projects and the DOM-only exclusion list
  shared between the projects must stay consistent when files move.
- The recorded global and per-glob floors above may not be lowered or
  dropped; a path migration must move a threshold entry, not delete it.
- `knip.json` and `.dependency-cruiser.cjs` must stay Context-generic
  (`src/contexts/**`, `src/contexts/[^/]+/`), Playwright configs stay
  rooted at `./e2e`, the performance-budget baseline stays populated,
  and the required CI job names in `.github/workflows/ci.yml` stay.

### Config roles

| Config                      | Role                                                                                                                                                                                         |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vitest.ci.config.ts`       | Source of truth for CI and for `test`, `test:node`, `test:dom`, `test:coverage`, `test:changed`, `test:related`. Two projects (`node`, `dom`) partition all 600+ test files with no overlap. |
| `vitest.config.ts`          | Local WXT-plugin config only. Its include set is narrower (no `src/contexts/**`, `src/app/**`, `tools/**`); do not treat it as the CI detection set.                                         |
| `vitest.mutation.config.ts` | Four pure boundary tests for mutation runs; every file it names must also be detected by the CI config.                                                                                      |
| `vitest.workspace.ts`       | Storybook browser project; separate from the CI unit projects.                                                                                                                               |

Baseline at `557191d` (before #1207): node project 407 files / 6,194
tests, dom project 193 files / 1,610 tests — 600 files / 7,804 tests in
total, with no file detected twice or missed.

### What not to do

- Do not raise thresholds to chase a number — coverage is a signal, not a
  goal.
- Do not lower thresholds to make a failing build pass without
  understanding why coverage dropped.
- Do not exclude files from coverage to avoid threshold failures; add
  tests instead.
