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
  return !/[\[\](){}|*+?]/u.test(body) && body.includes('/')
}

/** file pattern が指す file path。 */
const patternFile = (pattern: string): string =>
  unescapePattern(pattern.slice(1, -1))

/** 同じ directory の別ファイル。file pattern がこれに一致したら範囲が広すぎる。 */
const siblingProbe = (file: string): string =>
  `${file.slice(0, file.lastIndexOf('/') + 1)}__unrecorded_probe__.ts`

const matchesPattern = (pattern: string, value: string): boolean =>
  new RegExp(pattern, 'u').test(value)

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

    for (const entry of ARCHITECTURE_EXCEPTION_BASELINE) {
      const rule = rules.find((candidate) => candidate.name === entry.rule)
      expect(rule, `rule ${entry.rule} must exist`).toBeDefined()
      if (!rule) {
        continue
      }

      if (entry.kind === 'from-exclusion') {
        // 対象 rule の from.pathNot に、この file だけを指す除外がある
        // こと（同 directory の別 file まで除外していたら失敗する）。
        const exclusions = (rule.from?.pathNot ?? []).filter(isFilePattern)
        const exclusion = exclusions.find(
          (pattern) => patternFile(pattern) === entry.from,
        )
        expect(
          exclusion,
          `${entry.rule} must exclude exactly ${entry.from}`,
        ).toBeDefined()
        if (exclusion) {
          expect(matchesPattern(exclusion, siblingProbe(entry.from))).toBe(
            false,
          )
        }
        // 除外がなければ違反になる辺であること（対象 rule の to に一致）。
        expect(
          rule.to?.path !== undefined && matchesPattern(rule.to.path, entry.to),
        ).toBe(true)
      } else {
        // allowed-target: 専用 rule の from がこの file だけを指し、
        // to.pathNot の許可先が台帳の範囲と一致すること。
        const fromPattern = rule.from?.path ?? ''
        expect(isFilePattern(fromPattern)).toBe(true)
        expect(patternFile(fromPattern)).toBe(entry.from)
        expect(matchesPattern(fromPattern, siblingProbe(entry.from))).toBe(
          false,
        )

        const pathNot = rule.to?.pathNot ?? []
        expect(
          pathNot.some((pattern) => matchesPattern(pattern, entry.to)),
          `${entry.rule} must allow ${entry.to}`,
        ).toBe(true)

        // 一般 rule と共通の許可先（自 domain・shared kernel・承認済み
        // pure shared）を除いた追加許可先は、すべて台帳に記録された
        // file でなければならない（未記録の許可拡大を拒否する）。
        const generalRuleName = entry.rule.slice(
          0,
          entry.rule.indexOf('-exception-'),
        )
        const generalRule = rules.find(
          (candidate) => candidate.name === generalRuleName,
        )
        const generalPathNot = new Set(generalRule?.to?.pathNot ?? [])
        const extraPatterns = pathNot.filter(
          (pattern) => !generalPathNot.has(pattern),
        )
        const recordedTargets = new Set(
          ARCHITECTURE_EXCEPTION_BASELINE.filter(
            (candidate) => candidate.rule === entry.rule,
          ).map((candidate) => candidate.to),
        )
        for (const pattern of extraPatterns) {
          expect(
            isFilePattern(pattern) && recordedTargets.has(patternFile(pattern)),
            `${entry.rule} allows unrecorded target ${pattern}`,
          ).toBe(true)
        }
      }
    }
  })

  it('has a ledger entry for every exception defined in the configuration', () => {
    const rules = loadForbiddenRules()
    const recordedFroms = new Set(
      ARCHITECTURE_EXCEPTION_BASELINE.map((entry) => entry.from),
    )

    for (const rule of rules) {
      // from.pathNot の file 単位除外はすべて台帳に記録されていること。
      for (const pattern of rule.from?.pathNot ?? []) {
        if (isFilePattern(pattern)) {
          expect(
            recordedFroms.has(patternFile(pattern)),
            `${rule.name ?? '(unnamed)'} excludes ${patternFile(pattern)} without a ledger entry`,
          ).toBe(true)
        }
      }
    }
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
