import { parse } from 'yaml'

import {
  validatePerformanceBaseline,
  validatePerformanceSources,
} from './performance-contract.ts'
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
): Diagnostic[] => [
  ...verifyScripts(files),
  ...verifyWorkflow(files),
  ...verifyArchitecture(files),
  ...(readText(files, '.storybook/main.ts').includes(
    '../src/contexts/**/*.stories.@(js|jsx|mjs|ts|tsx)',
  )
    ? []
    : [
        diagnostic(
          'gate-storybook',
          '.storybook/main.ts',
          'Context story glob missing',
        ),
      ]),
  ...playwrightConfigs
    .filter((file) => !readText(files, file).includes("testDir: './e2e"))
    .map((file) =>
      diagnostic('gate-playwright', file, 'Missing e2e test root'),
    ),
  ...verifyPerformance(files),
]
