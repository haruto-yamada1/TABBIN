import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
// oxlint-disable-next-line vitest/no-import-node-test -- Runs outside Vitest discovery.
import { after, before, describe, it } from 'node:test'

import { lineagePath, parseLineage } from './ci-contract/coverage-lineage.ts'
import { gateFiles } from './ci-contract/fixed-gates.ts'
import { collectInventory, isUnitTest } from './ci-contract/inventory.ts'
import { discoverTests } from './ci-contract/vitest-discovery.ts'

const projectRoot = path.resolve(import.meta.dirname, '..', '..')
const cli = path.join(import.meta.dirname, 'verify-vitest-ci-contract.ts')
const configPath = 'vitest.ci.config.ts'
const timeout = 30_000

const runContract = (root: string) => {
  const result = spawnSync(process.execPath, [cli, '--root', root], {
    encoding: 'utf8',
    timeout,
  })
  return {
    status: result.status,
    output: `${result.stdout}\n${result.stderr}`,
    error: result.error,
  }
}

const fixtureConfigs = [
  ...gateFiles,
  configPath,
  'tools/scripts/ci-contract/discovery-directories.ts',
  'vitest.mutation.config.ts',
  lineagePath,
]

/** 実設定を使い、ファイル名だけを一時treeへ複製する。 */
const populateFixture = (root: string): void => {
  for (const relative of collectInventory(projectRoot)) {
    const target = path.join(root, relative)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(
      target,
      isUnitTest(relative)
        ? readFileSync(path.join(projectRoot, relative))
        : '',
    )
  }
  for (const relative of fixtureConfigs) {
    const target = path.join(root, relative)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, readFileSync(path.join(projectRoot, relative)))
  }
  symlinkSync(
    path.join(projectRoot, 'node_modules'),
    path.join(root, 'node_modules'),
    'junction',
  )
}

const editFile = (
  root: string,
  file: string,
  edit: (content: string) => string,
  verify: () => void,
): void => {
  const target = path.join(root, file)
  const original = readFileSync(target, 'utf8')
  const changed = edit(original)
  if (changed === original) {
    throw new Error(`Fixture mutation did not change ${file}`)
  }
  try {
    writeFileSync(target, changed)
    verify()
  } finally {
    writeFileSync(target, original)
  }
}

const assertFailure = (
  result: ReturnType<typeof runContract>,
  diagnostic: string,
): void => {
  assert.ifError(result.error)
  assert.equal(result.status, 1, result.output)
  assert.ok(result.output.includes(diagnostic), result.output)
}

const assertSuccess = (result: ReturnType<typeof runContract>): void => {
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.output)
  assert.match(result.output, /CI contract verified/)
}

const excludeNodeTest = (content: string, file: string): string =>
  content.replace(
    "exclude: [...sharedExclude, '**/*.dom.test.ts', ...legacyDomTests]",
    `exclude: [...sharedExclude, '**/*.dom.test.ts', ...legacyDomTests, '${file}']`,
  )

const includeDomTest = (content: string, file: string): string =>
  content.replace(
    "'**/*.dom.test.ts', ...legacyDomTests]",
    `'**/*.dom.test.ts', ...legacyDomTests, '${file}']`,
  )

// 実 CLI で広い移行先 glob と exact successor の両方を検証する。
const probeStorageMigration = (root: string) => {
  const origin = 'src/lib/storage/settings.ts'
  const target = 'src/contexts/settings/application/settings.ts'
  const source = path.join(root, origin)
  const destination = path.join(root, target)
  const ledgerFile = path.join(root, lineagePath)
  const configFile = path.join(root, configPath)
  const sourceBytes = readFileSync(source)
  const ledgerText = readFileSync(ledgerFile, 'utf8')
  const configText = readFileSync(configFile, 'utf8')
  const value: unknown = JSON.parse(ledgerText)
  const lineage = parseLineage(value)
  const storageGlob = "'src/lib/storage/**': {"
  const floor = '{ statements: 95, branches: 88, functions: 90, lines: 95 },'
  const broad = configText.replace(
    storageGlob,
    `'src/contexts/settings/**': ${floor}\n        ${storageGlob}`,
  )
  if (broad === configText) {
    throw new Error('Storage glob fixture anchor missing')
  }
  try {
    mkdirSync(path.dirname(destination), { recursive: true })
    rmSync(source)
    writeFileSync(destination, sourceBytes)
    writeFileSync(
      ledgerFile,
      JSON.stringify({
        version: 1,
        ...lineage,
        successors: {
          ...lineage.successors,
          // 既存の successor（settings.ts → readSettings/public-api）を消すと
          // config 側の個別閾値が未知 glob になるため、置換ではなく追加する。
          [origin]: [...(lineage.successors[origin] ?? []), target],
        },
      }),
    )
    writeFileSync(configFile, broad)
    const missing = runContract(root)
    writeFileSync(
      configFile,
      broad.replace(
        storageGlob,
        `'${target}': ${floor}\n        ${storageGlob}`,
      ),
    )
    return { missing, accepted: runContract(root) }
  } finally {
    rmSync(destination, { force: true })
    writeFileSync(source, sourceBytes)
    writeFileSync(ledgerFile, ledgerText)
    writeFileSync(configFile, configText)
  }
}

void describe('independent Vitest CI contract', () => {
  let root = ''

  before(() => {
    root = mkdtempSync(
      path.join(realpathSync(os.tmpdir()), 'tabbin-ci-contract-'),
    )
    populateFixture(root)
  })

  after(() => {
    if (root) {
      rmSync(root, { recursive: true, force: true })
    }
  })

  void it('passes against the real tree', () =>
    assertSuccess(runContract(projectRoot)))
  void it('passes against the isolated tree', () =>
    assertSuccess(runContract(root)))

  void it('rejects disabled or replaced required CI commands at the actual CLI', () => {
    const file = '.github/workflows/ci.yml'
    const rejectReplacement = (replacement: string): void => {
      editFile(
        root,
        file,
        (source) => source.replace('run: bun run test:coverage', replacement),
        () => assertFailure(runContract(root), '[gate-required-step]'),
      )
    }
    for (const replacement of [
      'run: bun run test:coverage || true',
      'if: false\n        run: bun run test:coverage',
      'continue-on-error: true\n        run: bun run test:coverage',
    ]) {
      rejectReplacement(replacement)
    }
    editFile(
      root,
      file,
      (source) =>
        source.replace(
          'needs: [build-artifacts, firefox-native-release]',
          'needs: [build-artifacts]',
        ),
      () => assertFailure(runContract(root), '[gate-job-condition]'),
    )
    editFile(
      root,
      '.storybook/main.ts',
      (source) =>
        source.replace(
          '../src/contexts/**/*.stories.@(js|jsx|mjs|ts|tsx)',
          '../src/old/**/*.stories.@(js|jsx|mjs|ts|tsx)',
        ),
      () => assertFailure(runContract(root), '[gate-storybook]'),
    )
  })

  void it('rejects deleted steps, job-level tolerance and broken aggregation at the actual CLI', () => {
    const file = '.github/workflows/ci.yml'
    // G1: job名を残したまま必須step自体を削除する。
    editFile(
      root,
      file,
      (source) =>
        source.replace(
          '      - name: Run coverage with thresholds\n        run: bun run test:coverage\n',
          '',
        ),
      () => assertFailure(runContract(root), '[gate-required-step]'),
    )
    // G3: jobレベルの continue-on-error で必須jobの失敗を握りつぶす。
    editFile(
      root,
      file,
      (source) =>
        source.replace(
          '  coverage:\n    name: Coverage Thresholds\n',
          '  coverage:\n    name: Coverage Thresholds\n    continue-on-error: true\n',
        ),
      () => assertFailure(runContract(root), '[gate-job-condition]'),
    )
    // G4: 合流jobの結果照合stepを無害なコマンドへ置換する。
    editFile(
      root,
      file,
      (source) =>
        source.replace(
          'run: test "$COVERAGE_RESULT" = success',
          'run: echo ok',
        ),
      () => assertFailure(runContract(root), '[gate-required-step]'),
    )
  })

  void it('rejects a story glob that only remains in a comment at the actual CLI', () => {
    editFile(
      root,
      '.storybook/main.ts',
      (source) =>
        source.replace(
          "    '../src/contexts/**/*.stories.@(js|jsx|mjs|ts|tsx)',",
          "    // '../src/contexts/**/*.stories.@(js|jsx|mjs|ts|tsx)',",
        ),
      () => assertFailure(runContract(root), '[gate-storybook]'),
    )
  })

  void it('rejects aggregate env split across steps and job permission grants at the actual CLI', () => {
    const file = '.github/workflows/ci.yml'
    // 実行 step の env を誤値にし、正しい env は if: false の別 step にだけ置く。
    editFile(
      root,
      file,
      (source) =>
        source.replace(
          [
            '      - name: Require the complete covered suite to pass',
            '        env:',
            `          COVERAGE_RESULT: \${{ needs.coverage.result }}`,
            '        run: test "$COVERAGE_RESULT" = success',
          ].join('\n'),
          [
            '      - name: Require the complete covered suite to pass',
            '        env:',
            '          COVERAGE_RESULT: success',
            '        run: test "$COVERAGE_RESULT" = success',
            '      - name: Decoy aggregation step',
            '        if: false',
            '        env:',
            `          COVERAGE_RESULT: \${{ needs.coverage.result }}`,
            '        run: test "$COVERAGE_RESULT" = success',
          ].join('\n'),
        ),
      () => assertFailure(runContract(root), '[gate-required-step]'),
    )
    // 必須 job への job 単位の書込み権限付与を拒否する。
    editFile(
      root,
      file,
      (source) =>
        source.replace(
          '      contents: read\n      # Read only retained normalized artifacts',
          '      contents: write\n      # Read only retained normalized artifacts',
        ),
      () => assertFailure(runContract(root), '[gate-job-permissions]'),
    )
  })

  void it('rejects Academy and release targets dropped from the inventory at the actual CLI', () => {
    const drop = (file: string, diagnostic: string): void => {
      const target = path.join(root, file)
      rmSync(target)
      try {
        assertFailure(runContract(root), diagnostic)
      } finally {
        writeFileSync(target, '')
      }
    }
    drop('e2e/academy-ui.extension.spec.ts', '[gate-playwright-academy]')
    drop('e2e/options.extension.spec.ts', '[gate-playwright-release]')
  })

  void it('rejects exported overrides and testIgnore exclusions at the actual CLI', () => {
    // defaults の承認値を export 側で上書きすると、実効対象が変わる。
    editFile(
      root,
      'playwright.academy.config.ts',
      (source) =>
        source
          .replace("  testMatch: '**/academy-*.extension.spec.ts',\n", '')
          .replace(
            'export default defineConfig({',
            [
              'const defaults = {',
              "  testDir: './e2e',",
              "  testMatch: '**/academy-*.extension.spec.ts',",
              '}',
              'export default defineConfig({',
              '  ...defaults,',
              "  testMatch: '**/academy-fixtures.extension.spec.ts',",
            ].join('\n'),
          ),
      () => assertFailure(runContract(root), '[gate-playwright-academy]'),
    )
    // testIgnore で必須対象を1件だけ除外しても拒否する。
    editFile(
      root,
      'playwright.academy.config.ts',
      (source) =>
        source.replace(
          "  testMatch: '**/academy-*.extension.spec.ts',",
          "  testMatch: '**/academy-*.extension.spec.ts',\n  testIgnore: '**/academy-ui.extension.spec.ts',",
        ),
      () => assertFailure(runContract(root), '[gate-playwright-academy]'),
    )
  })

  void it('resolves and fails closed for testIgnore values at the actual CLI', () => {
    const reject = (declarations: string, expression: string): void => {
      editFile(
        root,
        'playwright.academy.config.ts',
        (source) =>
          source
            .replace(
              'export default defineConfig({',
              declarations === ''
                ? 'export default defineConfig({'
                : `${declarations}\nexport default defineConfig({`,
            )
            .replace(
              "  testMatch: '**/academy-*.extension.spec.ts',",
              `  testMatch: '**/academy-*.extension.spec.ts',\n  testIgnore: ${expression},`,
            ),
        () => assertFailure(runContract(root), '[gate-playwright-academy]'),
      )
    }

    reject(
      "const ignoredPatterns = ['**/academy-ui.extension.spec.ts']",
      'ignoredPatterns',
    )
    reject('', '[/academy-ui[.]extension[.]spec[.]ts/]')
    reject('', "'**/academy-{ui,practice}.extension.spec.ts'")
    reject(
      [
        'const firstPatterns = [/academy-ui[.]extension[.]spec[.]ts/]',
        "const secondPatterns = [...firstPatterns, '**/academy-progress.extension.spec.ts']",
        'const ignoredPatterns = [...secondPatterns]',
      ].join('\n'),
      'ignoredPatterns',
    )
    reject('', 'missingPatterns')
    reject('', 'process.env.CI_TEST_IGNORE')
    reject('', "new RegExp('^/.*academy-ui[.]extension[.]spec[.]ts')")
    reject('', "'**/ACADEMY-UI.EXTENSION.SPEC.TS'")
    reject(
      [
        'const ignoredPatterns: (string | RegExp)[] = []',
        "ignoredPatterns.push('**/academy-ui.extension.spec.ts')",
      ].join('\n'),
      'ignoredPatterns',
    )
    reject(
      [
        'const ignoredPatterns: (string | RegExp)[] = []',
        "ignoredPatterns['push']('**/academy-ui.extension.spec.ts')",
      ].join('\n'),
      'ignoredPatterns',
    )
    editFile(
      root,
      'playwright.academy.config.ts',
      (source) =>
        source
          .replace(
            'export default defineConfig({',
            "const ignoreKey = 'testIgnore'\nexport default defineConfig({",
          )
          .replace(
            "  testMatch: '**/academy-*.extension.spec.ts',",
            "  testMatch: '**/academy-*.extension.spec.ts',\n  [ignoreKey]: '**/academy-ui.extension.spec.ts',",
          ),
      () => assertFailure(runContract(root), '[gate-playwright-academy]'),
    )
    editFile(
      root,
      'playwright.academy.config.ts',
      (source) => {
        const exportStart = source.indexOf('export default defineConfig({')
        return (
          source.slice(0, exportStart) +
          [
            "const defaults = { testDir: './e2e', testMatch: '**/not-academy-*.extension.spec.ts' }",
            'function nestedScope() {',
            "  const defaults = { testDir: './e2e', testMatch: '**/academy-*.extension.spec.ts' }",
            '  return defaults',
            '}',
            'export default defineConfig({ ...defaults })',
          ].join('\n')
        )
      },
      () => assertFailure(runContract(root), '[gate-playwright-academy]'),
    )
    editFile(
      root,
      'playwright.academy.config.ts',
      (source) =>
        source.replace(
          "  testMatch: '**/academy-*.extension.spec.ts',",
          String.raw`  testMatch: '**/academy-*.extension.spec.ts',
  'test\u0049gnore': '**/academy-ui.extension.spec.ts',`,
        ),
      () => assertFailure(runContract(root), '[gate-playwright-academy]'),
    )
    editFile(
      root,
      'playwright.academy.config.ts',
      (source) =>
        source
          .replace(
            'export default defineConfig({',
            String.raw`const projectConfig = {}
projectConfig.testIgnore = '**/academy-ui.extension.spec.ts'
export default defineConfig({`,
          )
          .replace(
            "  projects: [{ name: 'academy-chromium', use: devices['Desktop Chrome'] }],",
            '  projects: [projectConfig],',
          ),
      () => assertFailure(runContract(root), '[gate-playwright-academy]'),
    )

    editFile(
      root,
      'playwright.academy.config.ts',
      (source) =>
        source
          .replace(
            'export default defineConfig({',
            "const projectConfig = { testIgnore: [] }\nprojectConfig.testIgnore.push('**/academy-ui.extension.spec.ts')\nexport default defineConfig({",
          )
          .replace(
            "  projects: [{ name: 'academy-chromium', use: devices['Desktop Chrome'] }],",
            '  projects: [projectConfig],',
          ),
      () => assertFailure(runContract(root), '[gate-playwright-academy]'),
    )

    editFile(
      root,
      'playwright.academy.config.ts',
      (source) =>
        source.replace(
          "  projects: [{ name: 'academy-chromium', use: devices['Desktop Chrome'] }],",
          "  projects: [{ name: 'academy-chromium', use: devices['Desktop Chrome'], testIgnore: '**/academy-ui.extension.spec.ts' }],",
        ),
      () => assertFailure(runContract(root), '[gate-playwright-academy]'),
    )
    editFile(
      root,
      'playwright.release.config.ts',
      (source) =>
        source.replace(
          "      name: 'release-chromium',",
          "      name: 'release-chromium',\n      testIgnore: '**/options.extension.spec.ts',",
        ),
      () => assertFailure(runContract(root), '[gate-playwright-release]'),
    )
    editFile(
      root,
      'playwright.release.config.ts',
      (source) =>
        source
          .replace(
            'export default defineConfig({',
            "const hiddenProjects = [{ testIgnore: '**/options.extension.spec.ts' }]\nexport default defineConfig({",
          )
          .replace('  projects: [', '  projects: hiddenProjects,'),
      () => {
        const result = runContract(root)
        assertFailure(result, '[gate-playwright-release]')
        assert.ok(
          result.output.includes(
            'Unable to safely resolve Playwright projects',
          ),
        )
      },
    )
    editFile(
      root,
      'playwright.academy.config.ts',
      (source) =>
        source.replace(
          "  testMatch: '**/academy-*.extension.spec.ts',",
          `  testMatch: '**/academy-*.extension.spec.ts',\n  'test\u0049gnore': '**/academy-ui.extension.spec.ts',`,
        ),
      () => assertFailure(runContract(root), '[gate-playwright-academy]'),
    )
    editFile(
      root,
      'playwright.academy.config.ts',
      (source) =>
        source
          .replace(
            'export default defineConfig({',
            `const projectConfig = {}\nprojectConfig.testIgnore = '**/academy-ui.extension.spec.ts'\nexport default defineConfig({`,
          )
          .replace(
            "  projects: [{ name: 'academy-chromium', use: devices['Desktop Chrome'] }],",
            '  projects: [projectConfig],',
          ),
      () => assertFailure(runContract(root), '[gate-playwright-academy]'),
    )
    const absolutePattern = `^${root}/e2e/academy-ui[.]extension[.]spec[.]ts$`
    const absoluteRegExp = `new RegExp(${JSON.stringify(absolutePattern)})`
    editFile(
      root,
      'playwright.academy.config.ts',
      (source) =>
        source.replace(
          "  testMatch: '**/academy-*.extension.spec.ts',",
          `  testMatch: '**/academy-*.extension.spec.ts',\n  testIgnore: ${absoluteRegExp},`,
        ),
      () => assertFailure(runContract(root), '[gate-playwright-academy]'),
    )
    reject('', "new RegExp('[')")

    editFile(
      root,
      'playwright.academy.config.ts',
      (source) =>
        source.replace(
          "  testMatch: '**/academy-*.extension.spec.ts',",
          `  testMatch: '**/academy-*.extension.spec.ts',\n  testIgnore: '**/not-required/**',`,
        ),
      () => assertSuccess(runContract(root)),
    )
  })

  void it('rejects fixed-path targets dropped after a Context migration at the actual CLI', () => {
    // G7: writer inventory の配線が quality:check から外れる。
    editFile(
      root,
      'package.json',
      (source) =>
        source.replace('bun run verify:storage-writer-inventory && ', ''),
      () => assertFailure(runContract(root), '[gate-script]'),
    )
    // G7: Knip の Context 対象 glob が移行で消える。
    editFile(
      root,
      'knip.json',
      (source) =>
        source.replace(
          'src/contexts/**/*.{ts,tsx}',
          'src/features/**/*.{ts,tsx}',
        ),
      () => assertFailure(runContract(root), '[gate-knip]'),
    )
  })

  const withFixtureFiles = (
    files: Record<string, string>,
    verify: () => void,
  ): void => {
    for (const [file, source] of Object.entries(files)) {
      const target = path.join(root, file)
      mkdirSync(path.dirname(target), { recursive: true })
      writeFileSync(target, source, { flag: 'wx' })
    }
    try {
      verify()
    } finally {
      for (const file of Object.keys(files)) {
        rmSync(path.join(root, file), { force: true })
      }
    }
  }

  void it('rejects relaxed performance limits and retries at the actual CLI', () => {
    editFile(
      root,
      'tools/performance-budget/report.ts',
      (source) =>
        source.replace(
          "'initial', 'search', 'category-switch'",
          "'initial', 'category-switch'",
        ),
      () => assertFailure(runContract(root), '[gate-performance-cases]'),
    )
    editFile(
      root,
      'tools/performance-budget/report.ts',
      (source) =>
        source.replace('readonlyTransactions: 12', 'readonlyTransactions: 13'),
      () => assertFailure(runContract(root), '[gate-performance-work]'),
    )
    editFile(
      root,
      'playwright.budget.config.ts',
      (source) => source.replace('retries: 0', 'retries: 1'),
      () => assertFailure(runContract(root), '[gate-performance-config]'),
    )
    editFile(
      root,
      'playwright.budget.config.ts',
      (source) =>
        source.replace('retries: 0', 'retries: 0, ...{ retries: Number(1) }'),
      () => assertFailure(runContract(root), '[gate-performance-config]'),
    )
    editFile(
      root,
      'docs/testing/performance-budget-baseline.json',
      (source) => source.replace('"repeatCount": 3', '"repeatCount": 1'),
      () => assertFailure(runContract(root), '[gate-performance]'),
    )
  })

  void it('accepts external Vitest snapshots beside a unit test', () => {
    const file = 'modules/example/value.test.ts'
    const snapshot = 'modules/example/__snapshots__/value.test.ts.snap'
    withFixtureFiles({ [file]: '', [snapshot]: '' }, () =>
      assertSuccess(runContract(root)),
    )
  })

  void it('ignores local dependencies and generated output in both discovery and inventory', () => {
    const localFiles = {
      'apm_modules/example/smoke.test.ts': '',
      'recordings/academy/generated.test.ts': '',
      'reports/mutation/generated.test.tsx': '',
      '.worktrees/other/src/worktree.test.ts': '',
      'blob-report/output.test.ts': '',
      'coverage/output.test.ts': '',
      'dist/output.test.ts': '',
      'playwright-report/output.test.ts': '',
      'storybook-static/output.test.ts': '',
      'test-results/output.test.ts': '',
    }
    withFixtureFiles(localFiles, () => {
      const inventory = new Set(collectInventory(root))
      const { ci } = discoverTests(root)
      const detected = new Set(ci.files.map(({ file }) => file))
      for (const file of Object.keys(localFiles)) {
        assert.equal(inventory.has(file), false, file)
        assert.equal(detected.has(file), false, file)
      }
      assertSuccess(runContract(root))
    })
  })

  void it('honors the official Vitest process environment when loading the config', () => {
    const file = 'modules/example/environment.test.ts'
    const enabled =
      "process.env.VITEST === 'true' && process.env.TEST === 'true'"
    withFixtureFiles({ [file]: '' }, () => {
      editFile(
        root,
        configPath,
        (content) =>
          content
            .replace(
              "exclude: [...sharedExclude, '**/*.dom.test.ts', ...legacyDomTests]",
              `exclude: [...sharedExclude, '**/*.dom.test.ts', ...legacyDomTests, ...(${enabled} ? ['${file}'] : [])]`,
            )
            .replace('statements: 90,', `statements: ${enabled} ? 89 : 90,`),
        () => {
          const result = runContract(root)
          assertFailure(result, `[test-undetected] ${file}`)
          assertFailure(result, '[coverage-floor]')
        },
      )
    })
  })

  void it('uses the same file/project pairs as the official list command without executing modules', () => {
    const fixtures = {
      'src/contexts/example/domain/probe.test.ts': 'node',
      'src/contexts/example/presentation/probe.dom.test.ts': 'dom',
      'src/contexts/example/presentation/view.test.tsx': 'dom',
      'root.test.ts': 'node',
      'src/components/formatLabel.test.ts': 'node',
      'src/entrypoints/plain.test.ts': 'node',
      'src/contexts/saved-tabs/presentation/app/format.test.ts': 'node',
      'modules/example/widget.test.ts': 'node',
      'modules/example/widget.node.test.tsx': 'node',
      'modules/blob-report/probe.test.ts': 'node',
      'modules/coverage/probe.test.ts': 'node',
      'modules/dist/probe.test.ts': 'node',
      'modules/playwright-report/probe.test.ts': 'node',
      'modules/storybook-static/probe.dom.test.ts': 'dom',
      'src/contexts/saved-tabs/domain/test-results/probe.test.ts': 'node',
    }
    const sources = Object.fromEntries(
      Object.keys(fixtures).map((file) => [
        file,
        'throw new Error("test body ran")',
      ]),
    )
    withFixtureFiles(sources, () => {
      const inventory = new Set(collectInventory(root))
      const { ci } = discoverTests(root)
      const result = spawnSync(
        process.execPath,
        [
          path.join(projectRoot, 'node_modules/vitest/vitest.mjs'),
          'list',
          '--config',
          configPath,
          '--filesOnly',
          '--no-fsModuleCache',
          '--json',
        ],
        { cwd: root, encoding: 'utf8', timeout },
      )
      assert.ifError(result.error)
      assert.equal(result.status, 0, result.stderr)
      const pairs = ci.files.map(({ file, projectName }) => ({
        file: path.join(root, file).replaceAll('\\', '/'),
        projectName,
      }))
      const official: unknown = JSON.parse(result.stdout)
      assert.ok(Array.isArray(official))
      const order = (left: { file: string }, right: { file: string }) =>
        left.file.localeCompare(right.file)
      assert.deepEqual(pairs.toSorted(order), official.toSorted(order))
      for (const [file, project] of Object.entries(fixtures)) {
        assert.ok(inventory.has(file), file)
        assert.deepEqual(
          ci.files
            .filter((spec) => spec.file === file)
            .map((spec) => spec.projectName),
          [project],
        )
      }
      assertSuccess(runContract(root))
    })
  })

  const excluded = [
    'tools/scripts/ci-contract/discovery.test.ts',
    'wxt.config.test.ts',
    'modules/example/fresh.test.ts',
    'modules/test-results/probe.test.ts',
  ]
  const registerExclusionProbe = (file: string): void => {
    void it(`fails when ${file} is excluded`, () => {
      const verify = () =>
        editFile(
          root,
          configPath,
          (content) => excludeNodeTest(content, file),
          () => {
            assertFailure(runContract(root), `[test-undetected] ${file}`)
          },
        )
      if (file.startsWith('modules/')) {
        withFixtureFiles({ [file]: '' }, verify)
      } else {
        verify()
      }
    })
  }

  for (const file of excluded) {
    registerExclusionProbe(file)
  }

  void it('fails when the same file is detected by two projects', () => {
    editFile(
      root,
      configPath,
      (content) => includeDomTest(content, 'wxt.config.test.ts'),
      () => {
        assertFailure(runContract(root), '[test-duplicated] wxt.config.test.ts')
      },
    )
  })

  void it('fails when a new root test is excluded', () => {
    const file = 'excluded-root.test.ts'
    withFixtureFiles({ [file]: '' }, () => {
      editFile(
        root,
        configPath,
        (content) => excludeNodeTest(content, file),
        () => {
          assertFailure(runContract(root), `[test-undetected] ${file}`)
        },
      )
    })
  })

  void it('fails when a relocated legacy DOM test loses its DOM runtime', () => {
    const origin =
      'src/contexts/saved-tabs/presentation/lib/scroll-controls.test.ts'
    const file = 'src/contexts/example/presentation/dom-controls.test.ts'
    const original = path.join(root, origin)
    const source = readFileSync(original, 'utf8')
    withFixtureFiles({ [file]: source }, () => {
      rmSync(original)
      try {
        editFile(
          root,
          configPath,
          (config) => config.replace(`  '${origin}',\n`, ''),
          () => {
            const result = runContract(root)
            assertFailure(
              result,
              `[test-environment] ${file}: Expected dom, found node`,
            )
            assert.doesNotMatch(result.output, /\[test-include-missing\]/)
          },
        )
      } finally {
        writeFileSync(original, source)
      }
    })
  })

  void it('fails when a pure domain test is put in the DOM project', () => {
    const file = 'src/contexts/saved-tabs/domain/value-objects/Url.test.ts'
    editFile(
      root,
      configPath,
      (content) => includeDomTest(excludeNodeTest(content, file), file),
      () => {
        assertFailure(
          runContract(root),
          `[test-environment] ${file}: Expected node, found happy-dom`,
        )
      },
    )
  })

  void it('fails closed on unknown test types', () => {
    const files = [
      'modules/example/new.test.mjs',
      'modules/example/types.test-d.ts',
    ]
    withFixtureFiles(
      Object.fromEntries(files.map((file) => [file, ''])),
      () => {
        const result = runContract(root)
        for (const file of files) {
          assertFailure(result, `[test-unclassified] ${file}`)
        }
      },
    )
  })

  void it('fails when a mutation test is excluded from CI', () => {
    const file = 'src/contexts/saved-tabs/domain/value-objects/Url.test.ts'
    editFile(
      root,
      configPath,
      (content) => excludeNodeTest(content, file),
      () => {
        assertFailure(runContract(root), `[test-mutation-missing] ${file}`)
      },
    )
  })

  void it('rejects a protected file moving to a weaker layer without lineage', () => {
    const origin = 'src/contexts/saved-tabs/domain/entities/UrlRecord.ts'
    const target = 'src/contexts/saved-tabs/application/UrlRecord.ts'
    const source = path.join(root, origin)
    const original = readFileSync(source, 'utf8')
    withFixtureFiles({ [target]: original }, () => {
      rmSync(source)
      try {
        assertFailure(
          runContract(root),
          `[coverage-lineage-missing] ${lineagePath}: Missing successor for ${origin}`,
        )
      } finally {
        writeFileSync(source, original)
      }
    })
  })

  void it('requires the exact successor threshold even with a valid Context glob', () => {
    const { missing, accepted } = probeStorageMigration(root)
    assertFailure(
      missing,
      'policy storage pattern src/contexts/settings/application/settings.ts has files but no threshold entry',
    )
    assertSuccess(accepted)
  })

  type Probe = [string, string, (content: string) => string, string]
  const probes: Probe[] = [
    [
      'a threshold disappears',
      configPath,
      (c) => c.replace('statements: 90,', ''),
      '[coverage-floor]',
    ],
    [
      'an exclusion has no reason',
      configPath,
      (c) =>
        c.replace(
          "'src/lib/storybook/**',",
          "'src/lib/storybook/**',\n        'src/contexts/**',",
        ),
      '[coverage-exclusion]',
    ],
    [
      'a workflow job disappears',
      '.github/workflows/ci.yml',
      (c) => c.replace('  coverage:\n', '  removed-coverage:\n'),
      '[gate-job]',
    ],
    [
      'the independent step disappears',
      '.github/workflows/ci.yml',
      (c) =>
        c.replace(
          'run: bun run verify:vitest-ci-contract',
          'run: echo skipped',
        ),
      '[gate-independent-step]',
    ],
    [
      'the config is malformed',
      configPath,
      () => 'export default null',
      '[repository-error]',
    ],
    [
      'the project is unknown',
      configPath,
      (c) => c.replace("name: 'node'", "name: 'unknown'"),
      '[test-projects]',
    ],
    [
      'the project default is wrong',
      configPath,
      (c) => c.replace("environment: 'node'", "environment: 'jsdom'"),
      '[test-project-environment]',
    ],
    [
      'mutation config cannot load',
      'vitest.mutation.config.ts',
      () => 'throw new Error("fixture config crashed")',
      'Vitest discovery exited with 1',
    ],
    [
      'Vitest emits invalid JSON',
      'vitest.mutation.config.ts',
      (c) => `console.log("fixture non-JSON stdout")\n${c}`,
      'SyntaxError:',
    ],
    [
      'the discovery result is entirely empty',
      configPath,
      (c) =>
        c.replace(
          'const sharedExclude = [',
          "const sharedExclude = [\n  '**/*',",
        ),
      'empty or invalid CI discovery result',
    ],
  ]
  const registerConfigProbe = ([name, file, edit, message]: Probe): void => {
    void it(`fails when ${name}`, () =>
      editFile(root, file, edit, () => {
        assertFailure(runContract(root), message)
      }))
  }

  for (const probe of probes) {
    registerConfigProbe(probe)
  }

  void it('fails closed when a required file cannot be read', () => {
    const file = path.join(root, configPath)
    const original = readFileSync(file)
    try {
      rmSync(file)
      assertFailure(runContract(root), '[repository-error]')
    } finally {
      writeFileSync(file, original)
    }
  })
})
