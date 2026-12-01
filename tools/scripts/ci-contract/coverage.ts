import { matchesAny, matchesGlob } from './discovery.ts'
import { diagnostic, isRecord } from './types.ts'
import type { CoverageShape, Diagnostic } from './types.ts'

const globalFloor = {
  statements: 90,
  branches: 85,
  functions: 90,
  lines: 90,
}

// Per-glob floors recorded from vitest.ci.config.ts at Issue #1207
// baseline (develop 557191d). Lowering or dropping an entry must fail
// this contract; a path migration must move the entry, not delete it.
const perGlobFloors: Record<
  string,
  { statements: number; branches: number; functions: number; lines: number }
> = {
  'src/lib/storage/**': {
    statements: 95,
    branches: 88,
    functions: 90,
    lines: 95,
  },
  'src/lib/background/**': {
    statements: 95,
    branches: 90,
    functions: 95,
    lines: 95,
  },
  'src/features/options/lib/import-export/**': {
    statements: 95,
    branches: 90,
    functions: 95,
    lines: 95,
  },
  'src/features/ai-chat/lib/**': {
    statements: 95,
    branches: 85,
    functions: 95,
    lines: 95,
  },
  'src/features/i18n/**': {
    statements: 90,
    branches: 75,
    functions: 95,
    lines: 90,
  },
  'src/contexts/saved-tabs/domain/**': {
    statements: 92,
    branches: 85,
    functions: 95,
    lines: 92,
  },
  'src/contexts/saved-tabs/application/**': {
    statements: 93,
    branches: 86,
    functions: 94,
    lines: 93,
  },
  'src/contexts/saved-tabs/infrastructure/persistence/**': {
    statements: 87,
    branches: 86,
    functions: 89,
    lines: 87,
  },
  'src/contexts/saved-tabs/presentation/**': {
    statements: 87,
    branches: 79,
    functions: 87,
    lines: 87,
  },
}

const coverageExcludeReasons: Record<string, string> = {
  '**/.worktrees/**': 'nested worktree checkouts are not this tree',
  'e2e/**':
    'Playwright E2E sources are exercised by E2E gates, not unit coverage',
  '.storybook/**': 'Storybook configuration, not production code',
  '**/*.stories.ts': 'Storybook stories are demos, not production code',
  '**/*.stories.tsx': 'Storybook stories are demos, not production code',
  '**/*.fixture.ts': 'test-only fixtures are exercised through their consumers',
  '**/*.fixture.tsx':
    'test-only fixtures are exercised through their consumers',
  '**/*.css': 'stylesheets carry no executable statements',
  'src/components/ui/**': 'generated shadcn-style UI primitives',
  'src/components/ai-elements/**':
    'vendored UI kit; per-file coverage deferred by the config comment',
  'src/components/ModeToggle.tsx':
    'theme primitive excluded until it gets dedicated tests',
  'src/components/ThemeProvider.tsx':
    'theme primitive excluded until it gets dedicated tests',
  'src/constants/defaultColors.ts':
    'constant table previously referenced by a non-src-relative pattern',
  'src/entrypoints/options/main.tsx':
    'entrypoint bootstrap previously referenced by a non-src-relative pattern',
  'src/lib/storybook/**':
    'storybook support library previously referenced by a non-src-relative pattern',
}

const coveragePath = 'vitest.ci.config.ts'

const validateFloor = (
  actual: Readonly<Record<string, unknown>>,
  floor: Readonly<Record<string, number>>,
  label: string,
): Diagnostic[] =>
  Object.entries(floor).flatMap(([metric, minimum]) => {
    const value = actual[metric]
    return typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= minimum
      ? []
      : [
          diagnostic(
            'coverage-floor',
            coveragePath,
            `${label} ${metric} must be at least ${minimum}`,
          ),
        ]
  })

const validateThresholds = (
  thresholds: Readonly<Record<string, unknown>>,
  production: readonly string[],
): Diagnostic[] => {
  const globs = Object.keys(thresholds).filter((key) => key.includes('/'))
  const invalidOwners = globs
    .filter((glob) => !/^src\/(lib|features|contexts)\//.test(glob))
    .map((glob) =>
      diagnostic('coverage-owner', coveragePath, `${glob} has no owner prefix`),
    )
  return [
    ...validateFloor(thresholds, globalFloor, 'global'),
    ...Object.entries(perGlobFloors).flatMap(([glob, floor]) => {
      const entry = thresholds[glob]
      return [
        ...validateFloor(isRecord(entry) ? entry : {}, floor, glob),
        ...(production.some((file) => matchesGlob(file, glob))
          ? []
          : [
              diagnostic(
                'coverage-empty-glob',
                coveragePath,
                `${glob} matches no production file`,
              ),
            ]),
      ]
    }),
    ...invalidOwners,
  ]
}

const validateExclusions = (
  exclude: readonly string[],
  allFiles: readonly string[],
): Diagnostic[] => {
  const unknown = exclude
    .filter((pattern) => !Object.hasOwn(coverageExcludeReasons, pattern))
    .map((pattern) =>
      diagnostic(
        'coverage-exclusion',
        coveragePath,
        `Unclassified: ${pattern}`,
      ),
    )
  const missing = Object.keys(coverageExcludeReasons)
    .filter((pattern) => !exclude.includes(pattern))
    .map((pattern) =>
      diagnostic('coverage-exclusion', coveragePath, `Removed: ${pattern}`),
    )
  const dead = exclude
    .filter(
      (pattern) =>
        pattern !== '**/.worktrees/**' &&
        !pattern.startsWith('**/*.') &&
        !allFiles.some((file) => matchesGlob(file, pattern)),
    )
    .map((pattern) =>
      diagnostic('coverage-dead-exclusion', coveragePath, pattern),
    )
  return [...unknown, ...missing, ...dead]
}

const validateContextCoverage = (
  production: readonly string[],
  exclude: readonly string[],
): Diagnostic[] => {
  const contextFiles = production.filter((file) =>
    file.startsWith('src/contexts/'),
  )
  const excluded = contextFiles.filter(
    (file) =>
      matchesAny(file, exclude) &&
      !file.endsWith('.fixture.ts') &&
      !file.endsWith('.fixture.tsx'),
  )
  return [
    ...(contextFiles.length === 0
      ? [diagnostic('coverage-context-empty', coveragePath, 'No Context files')]
      : []),
    ...excluded.map((file) =>
      diagnostic('coverage-context-excluded', file, 'Context source excluded'),
    ),
  ]
}

/** #1207の既存floorを維持する。所有権による継承は #1212 の責務。 */
export const validateCoverage = (
  coverage: CoverageShape,
  production: readonly string[],
  allFiles: readonly string[],
): Diagnostic[] => [
  ...validateThresholds(coverage.thresholds, production),
  ...validateExclusions(coverage.exclude, allFiles),
  ...validateContextCoverage(production, coverage.exclude),
  ...(coverage.include.includes('src/**/*.{ts,tsx}')
    ? []
    : [
        diagnostic(
          'coverage-include',
          coveragePath,
          'Missing full production denominator',
        ),
      ]),
]
