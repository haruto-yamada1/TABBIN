import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { ARCHITECTURE_EXCEPTION_BASELINE } from './architecture-exception-baseline'

const projectRoot = path.resolve(import.meta.dirname, '../../..')

type CruiserRule = {
  readonly name?: string
}

type CruiserConfig = {
  readonly forbidden: readonly CruiserRule[]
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
  const config = JSON.parse(output) as CruiserConfig['forbidden']
  return config
}

/** pattern 中の escape を外し、path 断片として比較できる形へ寄せる。 */
const unescapePattern = (value: string): string => value.replaceAll('\\', '')

describe('architecture exception baseline (issue #1192)', () => {
  it('records every exception with reason, owner, expiry and issue', () => {
    expect(ARCHITECTURE_EXCEPTION_BASELINE.length).toBeGreaterThan(0)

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

      const ruleText = unescapePattern(JSON.stringify(rule))
      expect(ruleText).toContain(unescapePattern(entry.from))

      // 専用 rule は対象 file 個別か、その祖先 directory 単位で
      // 許可範囲を bounded にしていること。
      const segments = entry.to.split('/')
      const candidates = segments.map((_, index) =>
        segments.slice(0, index + 1).join('/'),
      )
      const targetBounded =
        entry.kind !== 'allowed-target' ||
        candidates.some((candidate) =>
          ruleText.includes(unescapePattern(candidate)),
        )
      expect(targetBounded).toBe(true)
    }
  })

  it('points at real edges that still exist in the source tree', () => {
    for (const entry of ARCHITECTURE_EXCEPTION_BASELINE) {
      const fromPath = path.join(projectRoot, entry.from)
      expect(existsSync(fromPath), `${entry.from} must exist`).toBe(true)

      // 辺が解消された entry は stale として失敗させる（残置禁止）。
      const targetFragment = entry.to
        .replace(/^src\//u, '')
        .replace(/\.(ts|tsx|js|jsx)$/u, '')
      expect(readFileSync(fromPath, 'utf8')).toContain(targetFragment)
    }
  })
})
