import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { ARCHITECTURE_EXCEPTION_BASELINE } from './architecture-exception-baseline'

const projectRoot = path.resolve(import.meta.dirname, '../../..')

type CruiserRuleSide = {
  readonly path?: string
  readonly pathNot?: readonly string[]
}

type CruiserRule = {
  readonly name?: string
  readonly from?: CruiserRuleSide
  readonly to?: CruiserRuleSide
}

/**
 * cruiser 設定は Context 名から rule を動的生成するため、実プロセスで
 * 評価した結果を JSON 経由で受け取る（設定文字列の決め打ちをしない）。
 */
const loadForbiddenRules = (): readonly CruiserRule[] => {
  const configPath = path.join(projectRoot, '.dependency-cruiser.cjs')
  const output = execFileSync(
    process.execPath,
    [
      '-e',
      'const config = require(process.argv[1]); process.stdout.write(JSON.stringify(config.forbidden))',
      configPath,
    ],
    { encoding: 'utf8' },
  )
  return JSON.parse(output) as CruiserRule[]
}

/** pattern 中の escape を外し、path 断片として比較できる形へ寄せる。 */
const unescapePattern = (value: string): string => value.replaceAll('\\', '')

/**
 * 1 ファイルを完全一致で指す anchored pattern かどうか。group や
 * character class を含む pattern は範囲指定として扱い、個別例外とは
 * みなさない。
 */
const isFilePattern = (pattern: string): boolean => {
  if (!pattern.startsWith('^') || !pattern.endsWith('$')) {
    return false
  }
  const body = unescapePattern(pattern.slice(1, -1))
  const metacharacters = ['[', ']', '(', ')', '{', '}', '|', '*', '+', '?']
  return (
    !metacharacters.some((character) => body.includes(character)) &&
    body.includes('/')
  )
}

/** file pattern が指す file path。 */
const patternFile = (pattern: string): string =>
  unescapePattern(pattern.slice(1, -1))

/** 同じ directory の別ファイル。file pattern がこれに一致したら範囲が広すぎる。 */
const siblingProbe = (file: string): string =>
  `${file.slice(0, file.lastIndexOf('/') + 1)}__unrecorded_probe__.ts`

const matchesPattern = (pattern: string, value: string): boolean =>
  new RegExp(pattern, 'u').test(value)

type BaselineEntry = (typeof ARCHITECTURE_EXCEPTION_BASELINE)[number]

/** from-exclusion entry と対象 rule の対応を検証し、失敗理由を返す。 */
const checkFromExclusion = (
  entry: BaselineEntry,
  rule: CruiserRule,
): string[] => {
  const failures: string[] = []
  // 対象 rule の from.pathNot に、この file だけを指す除外があること
  // （同 directory の別 file まで除外していたら失敗する）。
  const exclusions = (rule.from?.pathNot ?? []).filter(isFilePattern)
  const exclusion = exclusions.find(
    (pattern) => patternFile(pattern) === entry.from,
  )
  if (!exclusion) {
    failures.push(`${entry.rule} must exclude exactly ${entry.from}`)
  } else if (matchesPattern(exclusion, siblingProbe(entry.from))) {
    failures.push(`${entry.rule} exclusion ${exclusion} is too broad`)
  }
  // 除外がなければ違反になる辺であること（対象 rule の to に一致）。
  if (rule.to?.path === undefined || !matchesPattern(rule.to.path, entry.to)) {
    failures.push(`${entry.rule} must cover target ${entry.to}`)
  }
  return failures
}

/** allowed-target entry と専用 rule の対応を検証し、失敗理由を返す。 */
const checkAllowedTarget = (
  entry: BaselineEntry,
  rule: CruiserRule,
  rules: readonly CruiserRule[],
): string[] => {
  const failures: string[] = []
  // 専用 rule の from がこの file だけを指すこと。
  const fromPattern = rule.from?.path ?? ''
  if (!isFilePattern(fromPattern) || patternFile(fromPattern) !== entry.from) {
    failures.push(`${entry.rule} from must name exactly ${entry.from}`)
  } else if (matchesPattern(fromPattern, siblingProbe(entry.from))) {
    failures.push(`${entry.rule} from ${fromPattern} is too broad`)
  }

  const pathNot = rule.to?.pathNot ?? []
  if (!pathNot.some((pattern) => matchesPattern(pattern, entry.to))) {
    failures.push(`${entry.rule} must allow ${entry.to}`)
  }

  // 一般 rule と共通の許可先（自 domain・shared kernel・承認済み pure
  // shared）を除いた追加許可先は、すべて台帳に記録された file でなければ
  // ならない（未記録の許可拡大を拒否する）。
  const generalRuleName = entry.rule.slice(0, entry.rule.indexOf('-exception-'))
  const generalRule = rules.find(
    (candidate) => candidate.name === generalRuleName,
  )
  const generalPathNot: ReadonlySet<string> = new Set(generalRule?.to?.pathNot)
  const recordedTargets = new Set(
    ARCHITECTURE_EXCEPTION_BASELINE.filter(
      (candidate) => candidate.rule === entry.rule,
    ).map((candidate) => candidate.to),
  )
  for (const pattern of pathNot) {
    if (generalPathNot.has(pattern)) {
      continue
    }
    if (!isFilePattern(pattern) || !recordedTargets.has(patternFile(pattern))) {
      failures.push(`${entry.rule} allows unrecorded target ${pattern}`)
    }
  }
  return failures
}

describe('architecture exception baseline (issue #1192)', () => {
  it('records every exception with reason, owner, expiry and issue', () => {
    // 台帳が空でもよい（全例外を解消した状態が最終形）。残っている
    // entry は全項目が必須。
    for (const entry of ARCHITECTURE_EXCEPTION_BASELINE) {
      expect(entry.rule).not.toBe('')
      expect(entry.reason).not.toBe('')
      expect(entry.owner).not.toBe('')
      expect(entry.issue).toBeGreaterThan(0)
      expect(entry.expires).toMatch(/^\d{4}-\d{2}-\d{2}$/u)
    }
  })

  it('has no duplicate or expired entries', () => {
    const keys = ARCHITECTURE_EXCEPTION_BASELINE.map(
      (entry) => `${entry.rule}|${entry.from}|${entry.to}`,
    )
    expect(new Set(keys).size).toBe(keys.length)

    const today = new Date().toISOString().slice(0, 10)
    for (const entry of ARCHITECTURE_EXCEPTION_BASELINE) {
      expect(entry.expires > today).toBe(true)
    }
  })

  it('matches a bounding rule in the dependency-cruiser configuration', () => {
    const rules = loadForbiddenRules()
    const failures: string[] = []

    for (const entry of ARCHITECTURE_EXCEPTION_BASELINE) {
      const rule = rules.find((candidate) => candidate.name === entry.rule)
      if (!rule) {
        failures.push(`rule ${entry.rule} must exist`)
        continue
      }

      failures.push(
        ...(entry.kind === 'from-exclusion'
          ? checkFromExclusion(entry, rule)
          : checkAllowedTarget(entry, rule, rules)),
      )
    }

    expect(failures).toEqual([])
  })

  it('has a ledger entry for every exception defined in the configuration', () => {
    const rules = loadForbiddenRules()
    const recordedFroms = new Set(
      ARCHITECTURE_EXCEPTION_BASELINE.map((entry) => entry.from),
    )

    const failures: string[] = []
    for (const rule of rules) {
      // from.pathNot の file 単位除外はすべて台帳に記録されていること。
      for (const pattern of rule.from?.pathNot ?? []) {
        if (
          isFilePattern(pattern) &&
          !recordedFroms.has(patternFile(pattern))
        ) {
          failures.push(
            `${rule.name ?? '(unnamed)'} excludes ${patternFile(pattern)} without a ledger entry`,
          )
        }
      }
    }

    expect(failures).toEqual([])
  })

  it('points at real edges that still exist in the resolved dependency graph', () => {
    // 解決済み依存グラフの from/to と照合する。コメント等に旧 import
    // の文字列が残っていても辺としては数えない。
    const output = execFileSync(
      process.execPath,
      [
        path.join(projectRoot, 'tools/legacy-tooling/arch-check.mjs'),
        '--config',
        path.join(projectRoot, '.dependency-cruiser.cjs'),
        'src',
        '--output-type',
        'json',
      ],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    )
    const cruise = JSON.parse(output) as {
      readonly modules: readonly {
        readonly source: string
        readonly dependencies: readonly { readonly resolved: string }[]
      }[]
    }
    const edges = new Set<string>()
    for (const moduleEntry of cruise.modules) {
      for (const dependency of moduleEntry.dependencies) {
        edges.add(`${moduleEntry.source}\n${dependency.resolved}`)
      }
    }

    for (const entry of ARCHITECTURE_EXCEPTION_BASELINE) {
      const fromPath = path.join(projectRoot, entry.from)
      expect(existsSync(fromPath), `${entry.from} must exist`).toBe(true)
      // 辺が解消された entry は stale として失敗させる（残置禁止）。
      expect(
        edges.has(`${entry.from}\n${entry.to}`),
        `${entry.from} -> ${entry.to} must be a resolved dependency edge`,
      ).toBe(true)
    }
  }, 60_000)
})
