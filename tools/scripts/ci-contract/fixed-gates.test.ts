import { describe, expect, it } from 'vitest'

import {
  academyTargets,
  playwrightConfigs,
  releaseTargets,
  validateFixedGates,
} from './fixed-gates.ts'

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

  it('accepts a story glob registered in the stories array', () => {
    const files = fixture()
    files.set(
      '.storybook/main.ts',
      "export default { stories: ['../src/contexts/**/*.stories.@(js|jsx|mjs|ts|tsx)'] }",
    )
    expect(validateFixedGates(files)).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'gate-storybook' }),
      ]),
    )
  })

  it('rejects a story glob that only remains inside a comment', () => {
    const files = fixture()
    files.set(
      '.storybook/main.ts',
      [
        'export default { stories: [',
        "  // '../src/contexts/**/*.stories.@(js|jsx|mjs|ts|tsx)',",
        "  '../src/app/**/*.stories.@(js|jsx|mjs|ts|tsx)',",
        '] }',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'gate-storybook' }),
      ]),
    )
  })

  it('rejects aggregate env split across separate steps', () => {
    const files = fixture()
    files.set(
      '.github/workflows/ci.yml',
      [
        'jobs:',
        '  run-tests:',
        '    name: Run Vitest Tests',
        '    needs: [coverage]',
        `    if: \${{ !cancelled() }}`,
        '    steps:',
        '      - env: { COVERAGE_RESULT: success }',
        '        run: test "$COVERAGE_RESULT" = success',
        '      - if: false',
        `        env: { COVERAGE_RESULT: "\${{ needs.coverage.result }}" }`,
        '        run: test "$COVERAGE_RESULT" = success',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'gate-required-step',
          message: 'run-tests: test "$COVERAGE_RESULT" = success',
        }),
      ]),
    )
  })

  it('accepts aggregate env on the single executing step', () => {
    const files = fixture()
    files.set(
      '.github/workflows/ci.yml',
      [
        'jobs:',
        '  run-tests:',
        '    name: Run Vitest Tests',
        '    needs: [coverage]',
        `    if: \${{ !cancelled() }}`,
        '    steps:',
        `      - env: { COVERAGE_RESULT: "\${{ needs.coverage.result }}" }`,
        '        run: test "$COVERAGE_RESULT" = success',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'gate-required-step',
          message: 'run-tests: test "$COVERAGE_RESULT" = success',
        }),
      ]),
    )
  })

  it('rejects a job-level permission grant on a required job', () => {
    const files = fixture()
    files.set(
      '.github/workflows/ci.yml',
      [
        'jobs:',
        '  flake-diagnostics:',
        '    name: Flaky Test Diagnostics',
        '    continue-on-error: true',
        '    permissions: { contents: write }',
        '    steps: []',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'gate-job-permissions' }),
      ]),
    )
  })

  it('rejects Academy and release targets missing from the inventory', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      "export default { testDir: './e2e', testMatch: '**/academy-*.extension.spec.ts' }",
    )
    files.set(
      'playwright.release.config.ts',
      [
        "export default { testDir: './e2e', testMatch: [",
        "  '**/release.extension.spec.ts',",
        "  '**/options.extension.spec.ts',",
        "  '**/expired-tabs-alarm-lifecycle.extension.spec.ts',",
        '] }',
      ].join('\n'),
    )
    const inventory = [...academyTargets, ...releaseTargets].filter(
      (file) =>
        file !== 'e2e/academy-ui.extension.spec.ts' &&
        file !== 'e2e/options.extension.spec.ts',
    )
    const issues = validateFixedGates(files, inventory)
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'gate-playwright-academy' }),
        expect.objectContaining({ code: 'gate-playwright-release' }),
      ]),
    )
    const complete = validateFixedGates(files, [
      ...academyTargets,
      ...releaseTargets,
    ])
    // 両診断コードそれぞれが存在しないことを個別に検査する
    // （arrayContaining の否定では片方だけの誤診断を検出できない）。
    expect(
      complete.filter(
        (issue) =>
          issue.code === 'gate-playwright-academy' ||
          issue.code === 'gate-playwright-release',
      ),
    ).toEqual([])
  })

  it('rejects an exported config that overrides approved defaults', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'const defaults = {',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        '}',
        'export default defineConfig({',
        '  ...defaults,',
        "  testMatch: '**/academy-fixtures.extension.spec.ts',",
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files, [...academyTargets])).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'gate-playwright-academy' }),
      ]),
    )
  })

  it('rejects a testIgnore that excludes exactly one required target', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        "  testIgnore: '**/academy-ui.extension.spec.ts',",
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files, [...academyTargets])).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'gate-playwright-academy',
          message:
            'Required target excluded by testIgnore: e2e/academy-ui.extension.spec.ts',
        }),
      ]),
    )
  })

  it('rejects a required target excluded through a const identifier', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        "const ignoredPatterns = ['**/academy-ui.extension.spec.ts']",
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        '  testIgnore: ignoredPatterns,',
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-academy',
        message:
          'Required target excluded by testIgnore: e2e/academy-ui.extension.spec.ts',
      }),
    )
  })

  it('rejects a required target excluded by a regular expression array', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        '  testIgnore: [/academy-ui[.]extension[.]spec[.]ts/],',
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-academy',
        message:
          'Required target excluded by testIgnore: e2e/academy-ui.extension.spec.ts',
      }),
    )
  })

  it('checks absolute file paths for RegExp testIgnore patterns', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        "  testIgnore: [new RegExp('^/.*academy-ui[.]extension[.]spec[.]ts')],",
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-academy',
        message:
          'Required target excluded by testIgnore: e2e/academy-ui.extension.spec.ts',
      }),
    )
  })

  it('resolves absolute testIgnore paths from the verifier root', () => {
    const files = fixture()
    const root = '/alternate/checkouts/tabbin'
    files.set(
      'playwright.academy.config.ts',
      [
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        "  testIgnore: [new RegExp('^/alternate/checkouts/tabbin/e2e/academy-ui[.]extension[.]spec[.]ts')],",
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files, [], root)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-academy',
        message:
          'Required target excluded by testIgnore: e2e/academy-ui.extension.spec.ts',
      }),
    )
  })

  it('fails closed for escaped property names that evaluate to testIgnore', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        String.raw`  'test\u0049gnore': '**/academy-ui.extension.spec.ts',`,
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({ code: 'gate-playwright-academy' }),
    )
  })

  it('fails closed when a project adds testIgnore after initialization', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'const projectConfig = {}',
        "projectConfig.testIgnore = '**/academy-ui.extension.spec.ts'",
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        '  projects: [projectConfig],',
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-academy',
        message: 'Unable to safely resolve testIgnore',
      }),
    )
  })

  it('resolves multiple testIgnore patterns through nested const spreads', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'const firstPatterns = [/academy-ui[.]extension[.]spec[.]ts/]',
        "const secondPatterns = [...firstPatterns, '**/academy-progress.extension.spec.ts']",
        'const ignoredPatterns = [...secondPatterns]',
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        '  testIgnore: ignoredPatterns,',
        '})',
      ].join('\n'),
    )
    const diagnostics = validateFixedGates(files).filter(
      (issue) => issue.code === 'gate-playwright-academy',
    )
    expect(diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          message:
            'Required target excluded by testIgnore: e2e/academy-ui.extension.spec.ts',
        }),
        expect.objectContaining({
          message:
            'Required target excluded by testIgnore: e2e/academy-progress.extension.spec.ts',
        }),
      ]),
    )
  })

  it.each([
    ['unresolved identifier', 'missingPatterns'],
    ['unresolved spread', '[...missingPatterns]'],
    ['dynamic call', 'loadIgnoredPatterns()'],
    ['dynamic property', 'process.env.CI_TEST_IGNORE'],
    [
      'conditional value',
      "process.env.CI ? ['**/academy-ui.extension.spec.ts'] : []",
    ],
  ])('fails closed for %s testIgnore values', (_kind, expression) => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        `  testIgnore: ${expression},`,
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-academy',
        message: 'Unable to safely resolve testIgnore',
      }),
    )
  })

  it('fails closed for glob syntax outside the contract matcher', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        "  testIgnore: '**/academy-{ui,practice}.extension.spec.ts',",
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-academy',
        message: 'Unable to safely resolve testIgnore',
      }),
    )
  })

  it('checks project-level release testIgnore expressions', () => {
    const files = fixture()
    files.set(
      'playwright.release.config.ts',
      [
        'const releaseIgnores = [/options[.]extension[.]spec[.]ts/]',
        'export default defineConfig({',
        "  testDir: './e2e',",
        '  testMatch: [',
        "    '**/release.extension.spec.ts',",
        "    '**/options.extension.spec.ts',",
        "    '**/expired-tabs-alarm-lifecycle.extension.spec.ts',",
        '  ],',
        '  projects: [{ testIgnore: releaseIgnores }],',
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-release',
        message:
          'Required target excluded by testIgnore: e2e/options.extension.spec.ts',
      }),
    )
  })

  it('matches Playwright string globs case-insensitively', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        "  testIgnore: '**/ACADEMY-UI.EXTENSION.SPEC.TS',",
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-academy',
        message:
          'Required target excluded by testIgnore: e2e/academy-ui.extension.spec.ts',
      }),
    )
  })

  it('checks project-level Academy testIgnore expressions', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        "  projects: [{ testIgnore: '**/academy-ui.extension.spec.ts' }],",
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-academy',
        message:
          'Required target excluded by testIgnore: e2e/academy-ui.extension.spec.ts',
      }),
    )
  })

  it('fails closed when release projects cannot be resolved', () => {
    const files = fixture()
    files.set(
      'playwright.release.config.ts',
      [
        "const releaseProjects = [{ testIgnore: '**/options.extension.spec.ts' }]",
        'export default defineConfig({',
        "  testDir: './e2e',",
        '  testMatch: [',
        "    '**/release.extension.spec.ts',",
        "    '**/options.extension.spec.ts',",
        "    '**/expired-tabs-alarm-lifecycle.extension.spec.ts',",
        '  ],',
        '  projects: releaseProjects,',
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-release',
        message: 'Unable to safely resolve Playwright projects',
      }),
    )
  })

  it('fails closed when a const testIgnore array is mutated', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'const ignoredPatterns: (string | RegExp)[] = []',
        "ignoredPatterns.push('**/academy-ui.extension.spec.ts')",
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        '  testIgnore: ignoredPatterns,',
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-academy',
        message: 'Unable to safely resolve testIgnore',
      }),
    )
  })

  it('fails closed for computed testIgnore property names', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        "const ignoreKey = 'testIgnore'",
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        "  [ignoreKey]: '**/academy-ui.extension.spec.ts',",
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({ code: 'gate-playwright-academy' }),
    )
  })

  it('does not resolve nested const declarations as project config', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'const defaults = {',
        "  testDir: './e2e',",
        "  testMatch: '**/not-academy-*.extension.spec.ts',",
        '}',
        'function nestedScope() {',
        '  const defaults = {',
        "    testDir: './e2e',",
        "    testMatch: '**/academy-*.extension.spec.ts',",
        '  }',
        '  return defaults',
        '}',
        'export default defineConfig({',
        '  ...defaults,',
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-academy',
        message: 'Academy target changed',
      }),
    )
  })

  it.each([
    "const alias = ignored; alias.push('**/academy-ui.extension.spec.ts')",
    'const holder = { ignored }; holder.ignored.push(/academy-ui/)',
    "const alias = ((ignored as string[])); alias[0] = '**/academy-ui.extension.spec.ts'",
  ])('rejects mutation through a reference (%s)', (mutation) => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'const ignored = []',
        mutation,
        "export default defineConfig({ testDir: './e2e', testMatch: '**/academy-*.extension.spec.ts', testIgnore: ignored })",
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-academy',
        message: 'Unable to safely resolve testIgnore',
      }),
    )
  })

  it.each([
    'defineConfig(safe, { testIgnore: [/academy/] })',
    'defineConfig({ ...safe, get testIgnore() { return [/academy/] } })',
    'defineConfig({ ...safe, testIgnore: [/other,pattern/, /academy-ui/] })',
  ])('checks the entire exported expression (%s)', (expression) => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        "const safe = { testDir: './e2e', testMatch: '**/academy-*.extension.spec.ts' }",
        `export default ${expression}`,
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({ code: 'gate-playwright-academy' }),
    )
  })

  it('fails closed for computed array mutators on testIgnore aliases', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'const ignoredPatterns: (string | RegExp)[] = []',
        "ignoredPatterns['push']('**/academy-ui.extension.spec.ts')",
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        '  testIgnore: ignoredPatterns,',
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-academy',
        message: 'Unable to safely resolve testIgnore',
      }),
    )
  })

  it('fails closed when a project testIgnore array is mutated through its owner', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'const projectConfig = { testIgnore: [] }',
        "projectConfig.testIgnore.push('**/academy-ui.extension.spec.ts')",
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        '  projects: [projectConfig],',
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-academy',
        message: 'Unable to safely resolve testIgnore',
      }),
    )
  })

  it('fails closed for an invalid RegExp testIgnore value', () => {
    const files = fixture()
    files.set(
      'playwright.academy.config.ts',
      [
        'export default defineConfig({',
        "  testDir: './e2e',",
        "  testMatch: '**/academy-*.extension.spec.ts',",
        "  testIgnore: [new RegExp('[')],",
        '})',
      ].join('\n'),
    )
    expect(validateFixedGates(files)).toContainEqual(
      expect.objectContaining({
        code: 'gate-playwright-academy',
        message: 'Unable to safely resolve testIgnore',
      }),
    )
  })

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
