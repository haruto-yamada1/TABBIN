import { describe, expect, it } from 'vitest'

import { playwrightConfigs, validateFixedGates } from './fixed-gates.ts'

// 最小fixture。実際の全設定は独立CLIの統合テストで検証する。
const fixture = (): Map<string, string> =>
  new Map([
    ['package.json', JSON.stringify({ scripts: {} })],
    ['.github/workflows/ci.yml', 'jobs: {}'],
    ['knip.json', JSON.stringify({ workspaces: { '.': {} } })],
    ['.dependency-cruiser.cjs', ''],
    ['.storybook/main.ts', ''],
    ['docs/testing/performance-budget-baseline.json', '{"cases":[]}'],
    ['tools/performance-budget/report.ts', ''],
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

describe('required workflow execution', () => {
  it.each(['if: false', 'continue-on-error: true'])(
    'rejects a disabled coverage step: %s',
    (condition) => {
      const files = fixture()
      files.set(
        '.github/workflows/ci.yml',
        [
          'jobs:',
          '  coverage:',
          '    name: Coverage Thresholds',
          '    steps:',
          '      - run: bun run test:coverage',
          `        ${condition}`,
        ].join('\n'),
      )
      expect(validateFixedGates(files)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'gate-required-step' }),
        ]),
      )
    },
  )

  it('rejects a run-tests job that does not depend on coverage', () => {
    const files = fixture()
    files.set('.github/workflows/ci.yml', 'jobs: {run-tests: {needs: []}}')
    expect(validateFixedGates(files)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'gate-failure-propagation' }),
      ]),
    )
  })
})

describe('performance baseline matrix', () => {
  it('rejects a partial baseline even when it is not empty', () => {
    const files = fixture()
    files.set(
      'docs/testing/performance-budget-baseline.json',
      JSON.stringify({
        cases: [
          {
            id: 'initial/1000/domain',
            scenario: 'initial',
            size: 1000,
            mode: 'domain',
            count: 3,
          },
        ],
      }),
    )
    expect(validateFixedGates(files)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'gate-performance',
          message: 'Missing required case: bulk-open/10000/backgroundTabs',
        }),
      ]),
    )
  })
})
