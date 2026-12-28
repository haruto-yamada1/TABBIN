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
  readonly severity?: string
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
const canonical = (file: string): string =>
  path.posix.normalize(file.replaceAll('\\', '/'))

const exactFile = (file: string): string =>
  `^${canonical(file).replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)}$`

const isFilePattern = (pattern: string): boolean => {
  if (!pattern.startsWith('^') || !pattern.endsWith('$')) {
    return false
  }
  const body = unescapePattern(pattern.slice(1, -1))
  const metacharacters = ['[', ']', '(', ')', '{', '}', '|', '*', '+', '?']
  return (
    pattern === exactFile(body) &&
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

// 専用 rule が元の禁止対象を狭めると pathNot に関係なく依存が通ってしまう。
// to.path が対象辺を含み、同じ禁止集合全体を維持することを確認する。
const coversTarget = (
  rule: CruiserRule,
  target: string,
  general: CruiserRule | undefined,
): boolean => {
  const pattern = rule.to?.path
  if (
    !pattern ||
    rule.severity !== 'error' ||
    general?.severity !== 'error' ||
    pattern !== general.to?.path ||
    rule.from?.pathNot !== undefined
  ) {
    return false
  }
  try {
    return matchesPattern(pattern, canonical(target))
  } catch {
    return false
  }
}

/** allowed-target entry と専用 rule の対応を検証し、失敗理由を返す。 */
const checkAllowedTarget = (
  entry: BaselineEntry,
  rule: CruiserRule,
  rules: readonly CruiserRule[],
  ledger: readonly BaselineEntry[] = ARCHITECTURE_EXCEPTION_BASELINE,
): string[] => {
  const failures: string[] = []
  const generalName =
    entry.rule === 'no-ai-chat-tools-to-business-outside-i18n'
      ? 'no-pure-shared-to-business'
      : entry.rule.split('-exception-')[0]
  const general = rules.find((candidate) => candidate.name === generalName)
  if (!coversTarget(rule, entry.to, general)) {
    failures.push(`${entry.rule} must cover target ${entry.to}`)
  }
  // 専用 rule の from がこの file だけを指すこと。
  const fromPattern = rule.from?.path ?? ''
  if (fromPattern !== exactFile(entry.from)) {
    failures.push(`${entry.rule} from must name exactly ${entry.from}`)
  } else if (matchesPattern(fromPattern, siblingProbe(entry.from))) {
    failures.push(`${entry.rule} from ${fromPattern} is too broad`)
  }

  const pathNot = rule.to?.pathNot ?? []
  if (!pathNot.includes(exactFile(entry.to))) {
    failures.push(`${entry.rule} must allow ${entry.to}`)
  }

  // 一般 rule と共通の許可先（自 domain・shared kernel・承認済み pure
  // shared）を除いた追加許可先は、すべて台帳に記録された file でなければ
  // ならない（未記録の許可拡大を拒否する）。
  const generalPathNot: ReadonlySet<string> = new Set(general?.to?.pathNot)
  const recordedTargets = new Set(
    ledger
      .filter((candidate) => candidate.rule === entry.rule)
      .map((candidate) => canonical(candidate.to)),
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

// A single production owner is an invariant, not an expiring migration edge.
// Verify the complete source and target, including exclusions for test fixtures.
const replacementRule = 'no-unowned-indexeddb-replacement'
const replacementOwner = 'src/app/composition/optionsBackupRecovery.ts'
const replacementTarget = String.raw`^src/contexts/[^/]+/infrastructure/persistence/indexed-db/IndexedDbPersistence(ReplacementAdapter|RecoverySnapshotRepository)\.ts$`
const ownerExclusions = [
  exactFile(replacementOwner),
  String.raw`^src/contexts/[^/]+/infrastructure/persistence/stateful/persistenceRuntime\.fixture\.ts$`,
  String.raw`\.test\.tsx?$`,
]
const checkOwnership = (rule: CruiserRule): boolean =>
  rule.name === replacementRule &&
  rule.severity === 'error' &&
  rule.from?.path === '^src/' &&
  rule.to?.path === replacementTarget &&
  rule.to.pathNot === undefined &&
  rule.from.pathNot?.length === ownerExclusions.length &&
  ownerExclusions.every((pattern) => rule.from?.pathNot?.includes(pattern))

describe('architecture exception baseline (issue #1192)', () => {
  it('requires the entire target scope and an exact allowlist entry', () => {
    const general = {
      name: 'no-foo-domain-outside-allowlist',
      severity: 'error',
      to: { path: '^src/' },
    }
    const entry: BaselineEntry = {
      rule: `${general.name}-exception-a`,
      from: 'src/contexts/foo/domain/A.ts',
      to: 'src/lib/legacy.ts',
      owner: 'foo',
      reason: 'fixture',
      expires: '2099-01-01',
      kind: 'allowed-target',
      issue: 1192,
    }
    const rule = {
      name: entry.rule,
      severity: 'error',
      from: { path: exactFile(entry.from) },
      to: { path: '^src/', pathNot: [exactFile(entry.to)] },
    }
    const rules = [
      general,
      { ...rule, name: `${general.name}-exception-b` },
      rule,
    ]
    const verify = (to: CruiserRuleSide, target = entry.to) =>
      checkAllowedTarget({ ...entry, to: target }, { ...rule, to }, rules, [
        entry,
      ])

    expect(verify(rule.to)).toEqual([])
    expect(verify(rule.to, String.raw`src\lib\legacy.ts`)).toEqual([])
    expect(verify(rule.to, './src/lib/./legacy.ts')).toEqual([])
    for (const scope of ['^src/other/', '^src/lib/', '[', '']) {
      expect(verify({ ...rule.to, path: scope })).toContain(
        `${entry.rule} must cover target ${entry.to}`,
      )
    }
    expect(verify({ pathNot: rule.to.pathNot })).not.toEqual([])
    expect(verify({ ...rule.to, pathNot: ['^src/lib/'] })).not.toEqual([])
    expect(
      verify({ ...rule.to, pathNot: ['^src/lib/legacy.ts$'] }),
    ).not.toEqual([])
    expect(
      verify({ ...rule.to, pathNot: [...rule.to.pathNot, '^src/lib/'] }),
    ).not.toEqual([])
  })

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
    // 既存 5 辺を上限とし、別ファイルへの差し替えも許可しない。
    const approved = new Set([
      'src/features/academy/application/lib/domainPracticeAssessment.test.ts -> src/app/composition/createPracticeComposition.ts',
      'src/contexts/saved-tabs/domain/services/UserSettingsDefaults.ts -> src/features/ai-chat/lib/systemPromptPresets.ts',
      'src/contexts/saved-tabs/domain/services/UserSettingsDefaults.ts -> src/lib/storage/zod-storage.ts',
      'src/constants/aiChatTools.ts -> src/features/i18n/lib/language.ts',
      'src/constants/aiChatTools.ts -> src/features/i18n/messages.ts',
    ])
    for (const entry of ARCHITECTURE_EXCEPTION_BASELINE) {
      expect(approved.delete(`${entry.from} -> ${entry.to}`)).toBe(true)
    }

    const today = new Date().toISOString().slice(0, 10)
    for (const entry of ARCHITECTURE_EXCEPTION_BASELINE) {
      expect(entry.expires > today).toBe(true)
    }
  })

  it('matches a bounding rule in the dependency-cruiser configuration', () => {
    const rules = loadForbiddenRules()
    const names = rules.map((rule) => rule.name)
    expect(new Set(names).size).toBe(names.length)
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

  it('requires the exact recovery owner and both replacement endpoints', () => {
    const rule = {
      name: replacementRule,
      severity: 'error',
      from: { path: '^src/', pathNot: ownerExclusions },
      to: { path: replacementTarget },
    }
    expect(checkOwnership(rule)).toBe(true)
    expect(
      checkOwnership({
        ...rule,
        from: { path: '^src/', pathNot: [...ownerExclusions, '^src/app/'] },
      }),
    ).toBe(false)
    expect(checkOwnership({ ...rule, to: { path: '^src/' } })).toBe(false)
    expect(
      checkOwnership({
        ...rule,
        to: { path: replacementTarget, pathNot: ['.*'] },
      }),
    ).toBe(false)
    expect(checkOwnership({ ...rule, name: 'unrelated' })).toBe(false)
  })

  it('has a ledger entry for every exception defined in the configuration', () => {
    const rules = loadForbiddenRules()
    const recordedFroms = new Set(
      ARCHITECTURE_EXCEPTION_BASELINE.map((entry) => entry.from),
    )

    const failures: string[] = []
    for (const rule of rules) {
      if (rule.name === replacementRule && !checkOwnership(rule)) {
        failures.push('Whole-model replacement owner changed')
      }
      // All migration exceptions must have a matching ledger entry.
      for (const pattern of rule.from?.pathNot ?? []) {
        if (
          isFilePattern(pattern) &&
          !(pattern === exactFile(replacementOwner) && checkOwnership(rule)) &&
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
