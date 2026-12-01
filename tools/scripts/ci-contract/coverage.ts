import {
  COVERAGE_POLICIES,
  GLOBAL_FLOOR,
  KNOWN_CONTEXTS,
  PRODUCTION_EXCLUSION_AUDIT,
  classifyProductionFile,
  contextNameOf,
} from './coverage-policy.ts'
import type { CoverageFloor } from './coverage-policy.ts'
import { matchesAny, matchesGlob } from './discovery.ts'
import { diagnostic, isRecord } from './types.ts'
import type { CoverageShape, Diagnostic } from './types.ts'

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
  'src/entrypoints/options/main.tsx':
    'entrypoint bootstrap previously referenced by a non-src-relative pattern',
  'src/lib/storybook/**':
    'storybook support library previously referenced by a non-src-relative pattern',
}

const coveragePath = 'vitest.ci.config.ts'

const floorEntries = (floor: CoverageFloor): [string, number][] => [
  ['statements', floor.statements],
  ['branches', floor.branches],
  ['functions', floor.functions],
  ['lines', floor.lines],
]

const validateFloor = (
  actual: Readonly<Record<string, unknown>>,
  floor: CoverageFloor,
  label: string,
): Diagnostic[] =>
  floorEntries(floor).flatMap(([metric, minimum]) => {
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

/**
 * policy ID を正とする floor 継承検査（Issue #1212）。
 * - policy の union（全 patterns の一致 file 合計）が空なら policy 消失。
 * - file が存在する pattern は config に登録され、floor が policy 以上必須。
 *   旧 path に file が残っていても、移行先 pattern 未登録なら失敗する。
 * - file が存在しない pattern は config 登録を要求しない。全移行後に
 *   旧 glob を撤去しても、移行先で policy ID と floor が維持されれば成功。
 * - config の glob がどの policy にも属さなければ未知 glob として失敗し、
 *   弱い glob の新設で基準を逃れる経路を塞ぐ。
 * - 同一 glob が複数 policy に属する場合は最も高い floor を要求する。
 */
const validatePolicies = (
  thresholds: Readonly<Record<string, unknown>>,
  production: readonly string[],
): Diagnostic[] => {
  const required = new Map<string, { policyId: string; floor: CoverageFloor }>()
  for (const policy of COVERAGE_POLICIES) {
    for (const pattern of policy.patterns) {
      const current = required.get(pattern)
      if (
        !current ||
        floorEntries(policy.floor).some(
          ([metric, value]) =>
            value >
            (floorEntries(current.floor).find(([m]) => m === metric)?.[1] ?? 0),
        )
      ) {
        required.set(pattern, { policyId: policy.id, floor: policy.floor })
      }
    }
  }
  const diagnostics: Diagnostic[] = [
    ...validateFloor(thresholds, GLOBAL_FLOOR, 'global'),
  ]
  for (const policy of COVERAGE_POLICIES) {
    const union = production.filter((file) => matchesAny(file, policy.patterns))
    if (union.length === 0) {
      diagnostics.push(
        diagnostic(
          'coverage-policy-empty',
          coveragePath,
          `policy ${policy.id} matches no production file`,
        ),
      )
    }
    for (const pattern of policy.patterns) {
      const matched = production.some((file) => matchesGlob(file, pattern))
      if (!matched) {
        continue
      }
      const entry = thresholds[pattern]
      if (!isRecord(entry)) {
        diagnostics.push(
          diagnostic(
            'coverage-policy-uncovered',
            coveragePath,
            `policy ${policy.id} pattern ${pattern} has files but no threshold entry`,
          ),
        )
        continue
      }
      diagnostics.push(...validateFloor(entry, policy.floor, pattern))
    }
  }
  // global の閾値キーは floor の metric 名だけ。それ以外のキーはすべて
  // glob として扱い、'/' を含まない glob でも未知 glob 検査を逃れない。
  const globalMetricKeys = new Set(
    floorEntries(GLOBAL_FLOOR).map(([key]) => key),
  )
  for (const glob of Object.keys(thresholds).filter(
    (key) => !globalMetricKeys.has(key),
  )) {
    if (!required.has(glob)) {
      diagnostics.push(
        diagnostic(
          'coverage-policy-unknown-glob',
          coveragePath,
          `${glob} belongs to no coverage policy`,
        ),
      )
      continue
    }
    // 登録済みだが file が存在しない glob は dead として失敗させる。
    if (!production.some((file) => matchesGlob(file, glob))) {
      diagnostics.push(
        diagnostic(
          'coverage-empty-glob',
          coveragePath,
          `${glob} matches no production file`,
        ),
      )
    }
  }
  return diagnostics
}

/**
 * 全 production file の分類検査。未分類 file、未登録 Context、
 * 分類 policy と pattern 適用の不一致（移行先で別 policy に落ちる等）を防ぐ。
 */
const validateClassification = (
  production: readonly string[],
): Diagnostic[] => {
  const diagnostics: Diagnostic[] = []
  for (const file of production) {
    const context = contextNameOf(file)
    if (context !== undefined && !KNOWN_CONTEXTS.includes(context)) {
      diagnostics.push(
        diagnostic(
          'coverage-policy-unknown-context',
          file,
          `unknown Context: ${context}`,
        ),
      )
      continue
    }
    const classification = classifyProductionFile(file)
    if (!classification) {
      diagnostics.push(
        diagnostic(
          'coverage-policy-unclassified',
          file,
          'production file has no owner/policy classification',
        ),
      )
      continue
    }
    if (classification.policyId === 'global') {
      continue
    }
    const policy = COVERAGE_POLICIES.find(
      (entry) => entry.id === classification.policyId,
    )
    if (!policy || !matchesAny(file, policy.patterns)) {
      diagnostics.push(
        diagnostic(
          'coverage-policy-mismatch',
          file,
          `classified as ${classification.policyId} but matches none of its patterns`,
        ),
      )
    }
  }
  return diagnostics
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
  // src 配下の本番コードを指す除外は個別監査への登録を必須とする。
  const unaudited = exclude
    .filter(
      (pattern) =>
        pattern.startsWith('src/') &&
        !Object.hasOwn(PRODUCTION_EXCLUSION_AUDIT, pattern),
    )
    .map((pattern) =>
      diagnostic(
        'coverage-exclusion-unaudited',
        coveragePath,
        `${pattern} excludes production code without an audit entry`,
      ),
    )
  return [...unknown, ...missing, ...dead, ...unaudited]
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

/** #1207のfloor維持に加え、#1212のpolicy継承・分類・除外監査を検証する。 */
export const validateCoverage = (
  coverage: CoverageShape,
  production: readonly string[],
  allFiles: readonly string[],
): Diagnostic[] => [
  ...validatePolicies(coverage.thresholds, production),
  ...validateClassification(production),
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
