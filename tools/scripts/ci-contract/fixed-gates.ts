import * as ts from '#typescript-parser'
import { parse } from 'yaml'

import {
  validatePerformanceBaseline,
  validatePerformanceSources,
} from './performance-contract.ts'
import {
  parsePlaywrightConfig,
  testIgnoreExcludes,
} from './playwright-test-ignore.ts'
import type { PlaywrightTestIgnorePattern } from './playwright-test-ignore.ts'
import {
  validateRequiredWorkflow,
  validateWorkflowTriggers,
} from './required-workflow.ts'
import { diagnostic, isRecord, requireRecord } from './types.ts'
import type { Diagnostic } from './types.ts'

const workflowPath = '.github/workflows/ci.yml'

export const playwrightConfigs = [
  'playwright.config.ts',
  'playwright.academy.config.ts',
  'playwright.budget.config.ts',
  'playwright.firefox.config.ts',
  'playwright.indexeddb.config.ts',
  'playwright.loads.config.ts',
  'playwright.release.config.ts',
  'playwright.rendering.config.ts',
  'playwright.visual.config.ts',
] as const

export const gateFiles = [
  'package.json',
  workflowPath,
  'knip.json',
  '.dependency-cruiser.cjs',
  '.storybook/main.ts',
  'docs/testing/performance-budget-baseline.json',
  'tools/performance-budget/report.ts',
  ...playwrightConfigs,
] as const

const testScripts = [
  'test',
  'test:coverage',
  'test:node',
  'test:dom',
  'test:changed',
  'test:related',
]

const requiredJobs = [
  'lint-typecheck',
  'build-artifacts',
  'verify-build',
  'run-tests',
  'coverage',
  'indexeddb-browser-semantics',
  'e2e-accessibility',
  'firefox-extension-smoke',
  'firefox-native-release',
  'performance-budget',
  'storybook-visual',
  'flake-diagnostics',
]

const readText = (files: ReadonlyMap<string, string>, file: string): string => {
  const content = files.get(file)
  if (content === undefined) {
    throw new Error(`Missing configuration: ${file}`)
  }
  return content
}

const readJson = (
  files: ReadonlyMap<string, string>,
  file: string,
): Record<string, unknown> => {
  const value: unknown = JSON.parse(readText(files, file))
  return requireRecord(value, file)
}

const contains = (value: unknown, text: string): boolean =>
  typeof value === 'string' && value.includes(text)

const hasEntry = (value: unknown, entry: string): boolean =>
  Array.isArray(value) && value.includes(entry)

const verifyScript = (valid: boolean, name: string): Diagnostic[] =>
  valid ? [] : [diagnostic('gate-script', 'package.json', name)]

const verifyScripts = (files: ReadonlyMap<string, string>): Diagnostic[] => {
  const scripts = requireRecord(
    readJson(files, 'package.json').scripts,
    'scripts',
  )
  return [
    ...testScripts.flatMap((name) =>
      verifyScript(contains(scripts[name], 'vitest.ci.config.ts'), name),
    ),
    ...['ci:test', 'ci:lint', 'arch:check'].flatMap((name) =>
      verifyScript(typeof scripts[name] === 'string', name),
    ),
    ...verifyScript(
      scripts['perf:budget'] ===
        'playwright test --config playwright.budget.config.ts --repeat-each=3',
      'perf:budget',
    ),
    ...verifyScript(
      contains(scripts['quality:check'], 'verify:storage-writer-inventory'),
      'quality:check / storage writer',
    ),
    ...verifyScript(
      contains(scripts['quality:check'], 'arch:check'),
      'quality:check / architecture',
    ),
    ...verifyScript(
      scripts['verify:vitest-ci-contract'] ===
        'node tools/scripts/verify-vitest-ci-contract.ts',
      'verify:vitest-ci-contract',
    ),
    ...verifyScript(
      contains(scripts['quality:check'], 'verify:vitest-ci-contract'),
      'quality:check / independent contract',
    ),
  ]
}

const isIndependentStep = (step: unknown): boolean =>
  isRecord(step) &&
  step.run === 'bun run verify:vitest-ci-contract' &&
  step.if === undefined &&
  step['continue-on-error'] === undefined

const verifyWorkflow = (files: ReadonlyMap<string, string>): Diagnostic[] => {
  const value: unknown = parse(readText(files, workflowPath))
  const workflow = requireRecord(value, workflowPath)
  const jobs = requireRecord(workflow.jobs, 'jobs')
  const lint = jobs['lint-typecheck']
  const steps = isRecord(lint) ? lint.steps : undefined
  const independent = Array.isArray(steps) && steps.some(isIndependentStep)
  return [
    ...validateWorkflowTriggers(workflow),
    ...validateRequiredWorkflow(jobs),
    ...requiredJobs
      .filter((name) => !isRecord(jobs[name]))
      .map((name) => diagnostic('gate-job', workflowPath, name)),
    ...(independent
      ? []
      : [
          diagnostic(
            'gate-independent-step',
            workflowPath,
            'Missing unconditional independent contract step',
          ),
        ]),
  ]
}

const verifyArchitecture = (
  files: ReadonlyMap<string, string>,
): Diagnostic[] => {
  const workspaces = requireRecord(
    readJson(files, 'knip.json').workspaces,
    'workspaces',
  )
  const root = requireRecord(workspaces['.'], 'Knip root workspace')
  const cruiser = readText(files, '.dependency-cruiser.cjs')
  const knipValid =
    hasEntry(root.project, 'src/contexts/**/*.{ts,tsx}') &&
    hasEntry(root.entry, 'src/contexts/**/*.{test,stories}.{ts,tsx}')
  const cruiserValid =
    cruiser.includes('src/contexts/[^/]+/') &&
    !cruiser.includes('src/contexts/saved-tabs/')
  return [
    ...(knipValid
      ? []
      : [diagnostic('gate-knip', 'knip.json', 'Context glob missing')]),
    ...(cruiserValid
      ? []
      : [
          diagnostic(
            'gate-architecture',
            '.dependency-cruiser.cjs',
            'Context-generic architecture glob missing',
          ),
        ]),
  ]
}

type Scan = { readonly text: string; readonly next: number }

const scanLineComment = (source: string, start: number): Scan => {
  let i = start
  while (i < source.length && source.charAt(i) !== '\n') {
    i += 1
  }
  return { text: ' '.repeat(i - start), next: i }
}

const scanBlockComment = (source: string, start: number): Scan => {
  let i = start + 2
  let text = '  '
  while (
    i < source.length &&
    !(source.charAt(i) === '*' && source.charAt(i + 1) === '/')
  ) {
    text += source.charAt(i) === '\n' ? '\n' : ' '
    i += 1
  }
  return { text: `${text}  `, next: Math.min(i + 2, source.length) }
}

/** 文字列リテラルを保持しつつ行・ブロックコメントを空白へ置換する。 */
export const stripComments = (source: string): string => {
  let result = ''
  let quote: string | null = null
  for (let i = 0; i < source.length; i += 1) {
    const char = source.charAt(i)
    const next = source.charAt(i + 1)
    if (quote !== null) {
      result += char
      if (char === '\\') {
        result += next
        i += 1
      } else if (char === quote) {
        quote = null
      }
      continue
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char
      result += char
      continue
    }
    if (char === '/' && next === '/') {
      const scan = scanLineComment(source, i)
      result += scan.text
      i = scan.next - 1
      continue
    }
    if (char === '/' && next === '*') {
      const scan = scanBlockComment(source, i)
      result += scan.text
      i = scan.next - 1
      continue
    }
    result += char
  }
  return result
}

const stringLiterals = (segment: string): string[] =>
  [...segment.matchAll(/'([^']*)'|"([^"]*)"/g)].map(
    (match) => match[1] ?? match[2] ?? '',
  )

/** コメント除外後の有効な `stories` 配列に登録された glob を返す。 */
export const storybookStories = (source: string): string[] => {
  const uncommented = stripComments(source)
  const key = /stories\s*:/.exec(uncommented)
  if (key === null) {
    return []
  }
  const open = uncommented.indexOf('[', key.index)
  if (open === -1) {
    return []
  }
  let depth = 0
  let quote: string | null = null
  for (let i = open; i < uncommented.length; i += 1) {
    const char = uncommented.charAt(i)
    if (quote !== null) {
      if (char === '\\') {
        i += 1
      } else if (char === quote) {
        quote = null
      }
      continue
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char
    } else if (char === '[') {
      depth += 1
    } else if (char === ']') {
      depth -= 1
      if (depth === 0) {
        return stringLiterals(uncommented.slice(open, i + 1))
      }
    }
  }
  return []
}

const configList = (
  config: ReadonlyMap<string, ts.Expression> | null,
  key: string,
): string[] => {
  const raw = config?.get(key)
  if (!raw) {
    return []
  }
  if (ts.isStringLiteralLike(raw)) {
    return [raw.text]
  }
  if (
    !ts.isArrayLiteralExpression(raw) ||
    !raw.elements.every(ts.isStringLiteralLike)
  ) {
    return []
  }
  return raw.elements
    .filter(ts.isStringLiteralLike)
    .map((element) => element.text)
}

const configValue = (
  config: ReadonlyMap<string, ts.Expression> | null,
  key: string,
) => {
  const raw = config?.get(key)
  return raw && ts.isStringLiteralLike(raw) ? raw.text : undefined
}

export const academyTargets = [
  'e2e/academy-domain-practice.extension.spec.ts',
  'e2e/academy-fixtures.extension.spec.ts',
  'e2e/academy-practice.extension.spec.ts',
  'e2e/academy-progress.extension.spec.ts',
  'e2e/academy-quality.extension.spec.ts',
  'e2e/academy-screen-guide.extension.spec.ts',
  'e2e/academy-ui.extension.spec.ts',
  'e2e/academy-videos.extension.spec.ts',
] as const

export const releaseTargets = [
  'e2e/release.extension.spec.ts',
  'e2e/options.extension.spec.ts',
  'e2e/expired-tabs-alarm-lifecycle.extension.spec.ts',
] as const

const releasePatterns = [
  '**/release.extension.spec.ts',
  '**/options.extension.spec.ts',
  '**/expired-tabs-alarm-lifecycle.extension.spec.ts',
] as const

/** testIgnore 群のいずれかで除外される必須対象を診断として返す。 */
const excludedByIgnore = (
  code: string,
  file: string,
  targets: readonly string[],
  ignores: readonly (readonly PlaywrightTestIgnorePattern[] | null)[],
  root: string,
): Diagnostic[] => {
  const issues = ignores.some((ignore) => ignore === null)
    ? [diagnostic(code, file, 'Unable to safely resolve testIgnore')]
    : []
  const patterns = ignores.flatMap((ignore) => ignore ?? [])
  issues.push(
    ...targets
      .filter((target) => testIgnoreExcludes(patterns, target, root))
      .map((target) =>
        diagnostic(
          code,
          file,
          `Required target excluded by testIgnore: ${target}`,
        ),
      ),
  )
  return issues
}

const verifyAcademy = (
  files: ReadonlyMap<string, string>,
  root: string,
): Diagnostic[] => {
  const issues: Diagnostic[] = []
  const academyFile = 'playwright.academy.config.ts'
  const academy = readText(files, academyFile)
  const academySettings = parsePlaywrightConfig(academy, academyFile)
  const academyConfig = academySettings?.config ?? null
  if (!academySettings?.resolved) {
    issues.push(
      diagnostic(
        'gate-playwright-academy',
        academyFile,
        'Unable to safely resolve Playwright projects',
      ),
    )
  }
  if (
    configValue(academyConfig, 'testDir') !== './e2e' ||
    configValue(academyConfig, 'testMatch') !== '**/academy-*.extension.spec.ts'
  ) {
    issues.push(
      diagnostic(
        'gate-playwright-academy',
        academyFile,
        'Academy target changed',
      ),
    )
  }
  // testIgnore で必須対象が除外される設定も対象変更として拒否する。
  issues.push(
    ...excludedByIgnore(
      'gate-playwright-academy',
      academyFile,
      academyTargets,
      academySettings?.ignores ?? [null],
      root,
    ),
  )
  return issues
}

const verifyRelease = (
  files: ReadonlyMap<string, string>,
  root: string,
): Diagnostic[] => {
  const issues: Diagnostic[] = []
  const releaseFile = 'playwright.release.config.ts'
  const release = readText(files, releaseFile)
  const releaseSettings = parsePlaywrightConfig(release, releaseFile)
  const releaseConfig = releaseSettings?.config ?? null
  const releaseProjects = releaseSettings?.projects ?? []
  if (!releaseSettings?.resolved) {
    issues.push(
      diagnostic(
        'gate-playwright-release',
        releaseFile,
        'Unable to safely resolve Playwright projects',
      ),
    )
  }
  const patterns = [
    ...configList(releaseConfig, 'testMatch'),
    ...releaseProjects.flatMap((project) => configList(project, 'testMatch')),
  ]
  if (
    configValue(releaseConfig, 'testDir') !== './e2e' ||
    !releaseSettings?.resolved ||
    patterns.length !== releasePatterns.length ||
    !releasePatterns.every((pattern) => patterns.includes(pattern))
  ) {
    issues.push(
      diagnostic(
        'gate-playwright-release',
        releaseFile,
        'Release target changed',
      ),
    )
  }
  issues.push(
    ...excludedByIgnore(
      'gate-playwright-release',
      releaseFile,
      releaseTargets,
      releaseSettings?.ignores ?? [null],
      root,
    ),
  )
  return issues
}

const verifyPlaywrightMigration = (
  files: ReadonlyMap<string, string>,
  inventory: readonly string[],
  root: string,
): Diagnostic[] => {
  const issues = [...verifyAcademy(files, root), ...verifyRelease(files, root)]
  const academyFile = 'playwright.academy.config.ts'
  const releaseFile = 'playwright.release.config.ts'
  if (inventory.length > 0) {
    const present = new Set(inventory)
    for (const target of academyTargets) {
      if (!present.has(target)) {
        issues.push(
          diagnostic(
            'gate-playwright-academy',
            academyFile,
            `Missing Academy target: ${target}`,
          ),
        )
      }
    }
    for (const target of releaseTargets) {
      if (!present.has(target)) {
        issues.push(
          diagnostic(
            'gate-playwright-release',
            releaseFile,
            `Missing release target: ${target}`,
          ),
        )
      }
    }
  }
  return issues
}

const verifyPerformance = (
  files: ReadonlyMap<string, string>,
): Diagnostic[] => {
  const file = 'docs/testing/performance-budget-baseline.json'
  const baseline = readJson(files, file)
  return [
    ...validatePerformanceBaseline(baseline),
    ...validatePerformanceSources(
      readText(files, 'tools/performance-budget/report.ts'),
      readText(files, 'playwright.budget.config.ts'),
    ),
  ]
}

/** 既存の固定パス契約を独立して実行する。意味の強化は #1214/#1215。 */
export const validateFixedGates = (
  files: ReadonlyMap<string, string>,
  inventory: readonly string[] = [],
  root = process.cwd(),
): Diagnostic[] => [
  ...verifyScripts(files),
  ...verifyWorkflow(files),
  ...verifyArchitecture(files),
  ...(storybookStories(readText(files, '.storybook/main.ts')).includes(
    '../src/contexts/**/*.stories.@(js|jsx|mjs|ts|tsx)',
  )
    ? []
    : [
        diagnostic(
          'gate-storybook',
          '.storybook/main.ts',
          'Context story glob missing from stories',
        ),
      ]),
  ...playwrightConfigs
    .filter((file) => !readText(files, file).includes("testDir: './e2e"))
    .map((file) =>
      diagnostic('gate-playwright', file, 'Missing e2e test root'),
    ),
  ...verifyPlaywrightMigration(files, inventory, root),
  ...verifyPerformance(files),
]
