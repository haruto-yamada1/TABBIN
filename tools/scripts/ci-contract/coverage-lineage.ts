import { createCoverageExclusionMatcher, matchesAny } from './coverage-glob.ts'
import { COVERAGE_POLICIES } from './coverage-policy.ts'
import type { CoveragePolicy } from './coverage-policy.ts'
import { diagnostic, requireRecord, requireStringList } from './types.ts'
import type { Diagnostic } from './types.ts'

export const lineagePath = 'tools/scripts/ci-contract/coverage-lineage.json'

export type Lineage = {
  readonly origins: Readonly<Record<string, readonly string[]>>
  readonly successors: Readonly<Record<string, readonly string[]>>
}

const isSourcePath = (file: string): boolean =>
  /^src\/[\w./-]+\.tsx?$/.test(file) &&
  !file.split('/').some((part) => ['', '.', '..'].includes(part)) &&
  !/\.(test|stories|fixture)\.tsx?$|\.d\.ts$/.test(file)

const parsePaths = (value: unknown, label: string): string[] => {
  const paths = requireStringList(value, label)
  if (
    paths.length === 0 ||
    paths.some((file) => !isSourcePath(file)) ||
    new Set(paths).size !== paths.length
  ) {
    throw new TypeError(`Invalid or duplicate source paths: ${label}`)
  }
  return paths
}

/** 台帳は外部入力として検証し、glob や空の移行先を許可しない。 */
export const parseLineage = (value: unknown): Lineage => {
  const record = requireRecord(value, lineagePath)
  if (record.version !== 1) {
    throw new TypeError('Unsupported coverage lineage version')
  }
  const origins = requireRecord(record.origins, 'origins')
  const successors = requireRecord(record.successors, 'successors')
  return {
    origins: Object.fromEntries(
      Object.entries(origins).map(([id, paths]) => [id, parsePaths(paths, id)]),
    ),
    successors: Object.fromEntries(
      Object.entries(successors).map(([file, paths]) => [
        parsePaths([file], 'origin')[0] ?? '',
        parsePaths(paths, file),
      ]),
    ),
  }
}

type Inventory = {
  readonly files: ReadonlySet<string>
  readonly covered: ReadonlySet<string>
}

type LineageResult = {
  readonly policies: readonly CoveragePolicy[]
  readonly diagnostics: readonly Diagnostic[]
}

const issue = (code: string, message: string): Diagnostic =>
  diagnostic(code, lineagePath, message)

const validateOrigin = (
  origin: string,
  successors: readonly string[],
  inventory: Inventory,
): Diagnostic[] => {
  const missing = !inventory.files.has(origin) && successors.length === 0
  const excluded = inventory.files.has(origin) && !inventory.covered.has(origin)
  const invalid = successors.filter(
    (target) => target === origin || !inventory.covered.has(target),
  )
  return [
    ...(missing
      ? [issue('coverage-lineage-missing', `Missing successor for ${origin}`)]
      : []),
    ...(excluded
      ? [issue('coverage-lineage-excluded', `Excluded origin: ${origin}`)]
      : []),
    ...invalid.map((target) =>
      issue(
        'coverage-lineage-target',
        `Invalid successor ${origin} -> ${target}`,
      ),
    ),
  ]
}

const resolvePolicy = (
  policy: CoveragePolicy,
  lineage: Lineage,
  inventory: Inventory,
): { policy: CoveragePolicy; diagnostics: Diagnostic[] } => {
  const origins = lineage.origins[policy.id] ?? []
  const inherited = origins.flatMap((file) => lineage.successors[file] ?? [])
  const enrolled = new Set([...origins, ...inherited])
  const newFiles = [...inventory.covered].filter(
    (file) => matchesAny(file, policy.patterns) && !enrolled.has(file),
  )
  return {
    // 移行先を exact glob として独立検査する。別 cohort の平均で旧 floor を
    // 隠せない。複数 origin/policy から同じ file へ統合することも可能。
    policy: {
      ...policy,
      patterns: [...new Set([...policy.patterns, ...inherited])],
    },
    diagnostics: [
      ...(origins.length === 0
        ? [issue('coverage-lineage-empty', `No origins for ${policy.id}`)]
        : []),
      ...origins.flatMap((file) =>
        validateOrigin(file, lineage.successors[file] ?? [], inventory),
      ),
      ...newFiles.map((file) =>
        issue('coverage-lineage-unenrolled', `${policy.id}: ${file}`),
      ),
    ],
  }
}

/**
 * 旧 cohort の source path が消えても、明示された現行 successor に同じ
 * floor を要求する。分割・統合・再移動では successor を全件更新する。
 * @example
 * // old.ts -> new-a.ts, new-b.ts の両方に元の floor を適用する
 */
export const resolveLineage = (
  lineage: Lineage,
  production: readonly string[],
  exclude: readonly string[],
): LineageResult => {
  const isExcluded = createCoverageExclusionMatcher(exclude)
  const inventory: Inventory = {
    files: new Set(production),
    covered: new Set(
      production.filter((file) => isSourcePath(file) && !isExcluded(file)),
    ),
  }
  const known = new Set(COVERAGE_POLICIES.map((policy) => policy.id))
  const origins = new Set(Object.values(lineage.origins).flat())
  const resolved = COVERAGE_POLICIES.map((policy) =>
    resolvePolicy(policy, lineage, inventory),
  )
  return {
    policies: resolved.map((entry) => entry.policy),
    diagnostics: [
      ...Object.keys(lineage.origins)
        .filter((id) => !known.has(id))
        .map((id) => issue('coverage-lineage-policy', `Unknown policy: ${id}`)),
      ...Object.keys(lineage.successors)
        .filter((file) => !origins.has(file))
        .map((file) =>
          issue('coverage-lineage-origin', `Unknown origin: ${file}`),
        ),
      ...resolved.flatMap((entry) => entry.diagnostics),
    ],
  }
}
