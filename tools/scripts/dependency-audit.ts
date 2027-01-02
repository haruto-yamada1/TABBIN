import JSON5 from 'json5'
import { satisfies, valid, validRange } from 'semver'
import { z } from 'zod'

import { extractNameAndVersion } from './generate-release-provenance'

const advisorySchema = z.object({
  id: z.number().int().positive(),
  url: z
    .string()
    .regex(
      /^https:\/\/github\.com\/advisories\/GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/,
    ),
  title: z.string().min(1),
  severity: z.enum(['info', 'low', 'moderate', 'high', 'critical']),
  vulnerable_versions: z.string().min(1),
})
const reportSchema = z.record(
  z.string().regex(/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/),
  z.array(advisorySchema).min(1),
)

export function evaluateDependencyAudit(input: {
  stdout: string
  status: number | null
}) {
  if (input.status !== 0 && input.status !== 1) {
    throw new Error(
      `Dependency audit unavailable (exit ${String(input.status)})`,
    )
  }
  const report = reportSchema.parse(JSON.parse(input.stdout))
  const advisories = Object.entries(report).flatMap(([name, entries]) =>
    entries.map((entry) => ({ package: name, ...entry })),
  )
  if ((advisories.length === 0) !== (input.status === 0)) {
    throw new Error('Dependency audit report and exit status are inconsistent')
  }
  const blocking = advisories.filter(
    ({ severity }) => severity === 'high' || severity === 'critical',
  )
  return { advisories, accepted: [], blocking }
}

type BlockingAdvisory = ReturnType<
  typeof evaluateDependencyAudit
>['blocking'][number]

const lockSchema = z.object({
  packages: z.record(z.string(), z.tuple([z.string()]).rest(z.unknown())),
})

/** lockfile の全解決から、実パッケージ名ごとの版を集める。 */
const lockedVersions = (content: string): Map<string, Set<string>> => {
  const result = new Map<string, Set<string>>()
  const lock = lockSchema.parse(JSON5.parse<unknown>(content))
  for (const [reference] of Object.values(lock.packages)) {
    const { name, version } = extractNameAndVersion(reference)
    result.set(name, (result.get(name) ?? new Set()).add(version))
  }
  return result
}

/**
 * High / Critical を、base の lockfile に無い版が持ち込んだものと、
 * base から残っているものに分ける。判定できないものは持ち込みとして扱う。
 */
export function splitIntroducedAdvisories(
  blocking: readonly BlockingAdvisory[],
  baseLock: string,
  headLock: string,
): { introduced: BlockingAdvisory[]; preexisting: BlockingAdvisory[] } {
  const base = lockedVersions(baseLock)
  const head = lockedVersions(headLock)
  const isPreexisting = (advisory: BlockingAdvisory): boolean => {
    const versions = [...(head.get(advisory.package) ?? [])]
    const readable = validRange(advisory.vulnerable_versions) !== null
    // git 参照など semver でない版は範囲と比べられないため、常に対象へ含める。
    // 範囲を解釈できない場合は、そのパッケージの全ての版を対象にする。
    const matched = versions.filter(
      (version) =>
        !readable ||
        valid(version) === null ||
        satisfies(version, advisory.vulnerable_versions, {
          includePrerelease: true,
        }),
    )
    // 読める範囲に一致する版が無い場合も、全ての版を対象にする。
    const affected = matched.length ? matched : versions
    return (
      affected.length > 0 &&
      affected.every((version) => base.get(advisory.package)?.has(version))
    )
  }
  return {
    introduced: blocking.filter((advisory) => !isPreexisting(advisory)),
    preexisting: blocking.filter(isPreexisting),
  }
}
