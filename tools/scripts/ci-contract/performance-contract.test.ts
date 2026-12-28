import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  validatePerformanceBaseline,
  validatePerformanceSources,
} from './performance-contract.ts'

const root = path.resolve(import.meta.dirname, '../../..')
const reportSource = readFileSync(
  path.join(root, 'tools/performance-budget/report.ts'),
  'utf8',
)
const configSource = readFileSync(
  path.join(root, 'playwright.budget.config.ts'),
  'utf8',
)
const baseline = JSON.parse(
  readFileSync(
    path.join(root, 'docs/testing/performance-budget-baseline.json'),
    'utf8',
  ),
) as Record<string, unknown>

const cloneBaseline = (): Record<string, unknown> => structuredClone(baseline)

type BaselineCase = {
  id: string
  work: Record<string, number>
  durationMs: { median: number; p95: number }
}

const baselineCase = (
  value: Record<string, unknown>,
  id: string,
): BaselineCase => {
  const cases = value.cases as BaselineCase[]
  const found = cases.find((entry) => entry.id === id)
  if (!found) {
    throw new Error(`baseline case not found: ${id}`)
  }
  return found
}

describe('validatePerformanceSources', () => {
  it('accepts the committed report and Playwright config', () => {
    expect(validatePerformanceSources(reportSource, configSource)).toEqual([])
  })

  it('rejects removing a scenario from REQUIRED_CASES (P1)', () => {
    const weakened = reportSource.replace(
      "'initial', 'search', 'category-switch'",
      "'initial', 'category-switch'",
    )
    expect(weakened).not.toBe(reportSource)
    expect(validatePerformanceSources(weakened, configSource)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'gate-performance-cases' }),
      ]),
    )
  })

  it('rejects shrinking a matrix size in REQUIRED_CASES (P1)', () => {
    const weakened = reportSource.replace(
      '([1000, 10000] as const).flatMap',
      '([1000] as const).flatMap',
    )
    expect(weakened).not.toBe(reportSource)
    expect(validatePerformanceSources(weakened, configSource)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'gate-performance-cases' }),
      ]),
    )
  })

  it('rejects raising a work budget by one (P2)', () => {
    const weakened = reportSource.replace(
      'readonlyTransactions: 12',
      'readonlyTransactions: 13',
    )
    expect(weakened).not.toBe(reportSource)
    expect(validatePerformanceSources(weakened, configSource)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'gate-performance-work' }),
      ]),
    )
  })

  it('rejects retries and extra workers in the budget config (P4)', () => {
    const withRetries = configSource.replace('retries: 0', 'retries: 1')
    expect(withRetries).not.toBe(configSource)
    expect(validatePerformanceSources(reportSource, withRetries)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'gate-performance-config' }),
      ]),
    )
    const withWorkers = configSource.replace('workers: 1', 'workers: 2')
    expect(withWorkers).not.toBe(configSource)
    expect(validatePerformanceSources(reportSource, withWorkers)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'gate-performance-config' }),
      ]),
    )
  })

  it('rejects a spread that overrides retries after the direct value', () => {
    const withSpread = configSource.replace(
      '  workers: 1,\n})',
      '  workers: 1,\n  ...{ retries: 1 },\n})',
    )
    expect(withSpread).not.toBe(configSource)
    expect(validatePerformanceSources(reportSource, withSpread)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'gate-performance-config' }),
      ]),
    )
  })

  it('rejects a block callback with control flow before its return', () => {
    const withGuard = reportSource.replace(
      [
        "      (['domain', 'custom'] as const).map((mode) => ({",
        '        id: `' +
          '$' +
          '{scenario}/' +
          '$' +
          '{size}/' +
          '$' +
          '{mode}`,',
        '        scenario,',
        '        size,',
        '        mode,',
        '      })),',
      ].join('\n'),
      [
        "      (['domain', 'custom'] as const).map((mode) => {",
        "        if (mode === 'domain') return []",
        '        return {',
        '          id: `' +
          '$' +
          '{scenario}/' +
          '$' +
          '{size}/' +
          '$' +
          '{mode}`,',
        '          scenario,',
        '          size,',
        '          mode,',
        '        }',
        '      }),',
      ].join('\n'),
    )
    expect(withGuard).not.toBe(reportSource)
    expect(validatePerformanceSources(withGuard, configSource)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'gate-performance-cases' }),
      ]),
    )
  })
})

describe('validatePerformanceBaseline', () => {
  it('accepts the committed baseline', () => {
    expect(validatePerformanceBaseline(baseline)).toEqual([])
  })

  it('rejects deleting a case from the baseline (P1)', () => {
    const weakened = cloneBaseline()
    weakened.cases = (weakened.cases as BaselineCase[]).filter(
      (entry) => entry.id !== 'search/1000/domain',
    )
    expect(validatePerformanceBaseline(weakened)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'gate-performance',
          message: 'Missing required case: search/1000/domain',
        }),
      ]),
    )
  })

  it('rejects worsening baseline work within the approved limit (P7)', () => {
    const worsened = cloneBaseline()
    baselineCase(worsened, 'search/1000/domain').work.readonlyTransactions = 1
    expect(validatePerformanceBaseline(worsened)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'gate-performance',
          message: 'Invalid work or duration evidence: search/1000/domain',
        }),
      ]),
    )
  })

  it('keeps duration advisory: different timings from another environment pass (C2)', () => {
    const remeasured = cloneBaseline()
    for (const entry of remeasured.cases as BaselineCase[]) {
      entry.durationMs = {
        median: entry.durationMs.median * 3 + 10,
        p95: entry.durationMs.p95 * 3 + 20,
      }
    }
    expect(validatePerformanceBaseline(remeasured)).toEqual([])
  })
})

describe('effective Playwright performance settings', () => {
  const errors = (properties: string, before = '') =>
    validatePerformanceSources(
      reportSource,
      `${before}\n${configSource.replace('retries: 0,', properties)}`,
    ).filter((issue) => issue.code === 'gate-performance-config')

  it.each([
    'retries: 0, ...unknownConfig, retries: Number(1),',
    'retries: 0, ...{retries: Number(1)},',
    'retries: 0, ...{ ...{ retries: dynamic() } },',
    'retries: 0, ...unknownConfig,',
    'retries: 0, ...{retries: missing}, ...{name:"budget"},',
    'retries: 0, ...{retries:1}, ...{workers:1},',
    'retries: 0, ...{[key]: 1},',
    'retries: 0, get retries(){return 1},',
    'retries: 0, retries,',
  ])('rejects unknown or relaxed final values: %s', (properties) => {
    expect(errors(properties)).toHaveLength(1)
  })

  it('respects explicit final properties and transparent spreads', () => {
    expect(
      errors(
        '...defaults, ...{retries: 2}, retries: 0, ...{name:"ok"},',
        'const defaults = {retries: 1} as const',
      ),
    ).toEqual([])
    expect(errors('retries: 2, ...{retries:0},')).toEqual([])
  })

  it('rejects project overrides and mutations of config constants', () => {
    const changed = configSource.replace(
      "name: 'budget-chromium',",
      "name: 'budget-chromium', retries: 1,",
    )
    expect(validatePerformanceSources(reportSource, changed)).toContainEqual(
      expect.objectContaining({ code: 'gate-performance-config' }),
    )
    expect(
      errors(
        '...defaults,',
        'const defaults = {retries: 0}; defaults.retries = 1',
      ),
    ).toHaveLength(1)
  })
})
