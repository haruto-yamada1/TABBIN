import { describe, expect, it } from 'vitest'

import { playwrightConfigs, validateFixedGates } from './fixed-gates.ts'

// 最小fixture。実際の全設定は独立CLIの統合テストで検証する。
const fixture = (): Map<string, string> =>
  new Map([
    ['package.json', JSON.stringify({ scripts: {} })],
    ['.github/workflows/ci.yml', 'jobs: {}'],
    ['knip.json', JSON.stringify({ workspaces: { '.': {} } })],
    ['.dependency-cruiser.cjs', ''],
    ['docs/testing/performance-budget-baseline.json', '{"cases":[]}'],
    ...playwrightConfigs.map((file): [string, string] => [
      file,
      "testDir: './wrong'",
    ]),
  ])

describe('fixed gate diagnostics', () => {
  it('reports script, job, independent step and fixed path violations', () => {
    expect(validateFixedGates(fixture()).map((issue) => issue.code)).toEqual(
      expect.arrayContaining([
        'gate-script',
        'gate-job',
        'gate-independent-step',
        'gate-knip',
        'gate-architecture',
        'gate-playwright',
        'gate-performance',
      ]),
    )
  })

  it('fails closed when a required configuration is missing', () => {
    const files = fixture()
    files.delete('package.json')
    expect(() => validateFixedGates(files)).toThrow(
      'Missing configuration: package.json',
    )
  })
})
