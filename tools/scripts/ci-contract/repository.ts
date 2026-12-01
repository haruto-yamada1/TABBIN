import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  lineagePath,
  parseLineage,
  resolveLineage,
} from './coverage-lineage.ts'
import { validateCoverage } from './coverage.ts'
import { isTestFile, validateDiscovery } from './discovery.ts'
import { gateFiles, validateFixedGates } from './fixed-gates.ts'
import { requireRecord, requireString, requireStringList } from './types.ts'
import type { CiConfig, Diagnostic, ProjectShape } from './types.ts'

const inventoryRoots = ['src', 'tools', 'e2e', '.storybook']
const skippedDirectories = new Set([
  '.git',
  '.output',
  '.worktrees',
  '.wxt',
  'coverage',
  'dist',
  'node_modules',
  'playwright-report',
  'storybook-static',
  'test-results',
])

const collectFiles = (root: string, relativeRoot: string): string[] => {
  const entries = readdirSync(path.join(root, relativeRoot), {
    withFileTypes: true,
  })
  return entries.flatMap((entry) => {
    const relative = `${relativeRoot}/${entry.name}`
    if (!entry.isDirectory()) {
      return [relative]
    }
    return skippedDirectories.has(entry.name)
      ? []
      : collectFiles(root, relative)
  })
}

/** #1207の全木走査を一回に集約し、root直下のテストも保持する。 */
export const collectInventory = (root: string): string[] =>
  [
    ...inventoryRoots.flatMap((dir) => collectFiles(root, dir)),
    ...readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name),
  ].toSorted()

const isUnitTest = (file: string): boolean =>
  isTestFile(file) &&
  (file.startsWith('src/') || file.startsWith('tools/') || !file.includes('/'))

const isProduction = (file: string): boolean =>
  file.startsWith('src/') &&
  (file.endsWith('.ts') || file.endsWith('.tsx')) &&
  !isTestFile(file) &&
  !file.endsWith('.stories.ts') &&
  !file.endsWith('.stories.tsx') &&
  !file.endsWith('.d.ts')

const parseProject = (value: unknown): ProjectShape => {
  const test = requireRecord(
    requireRecord(value, 'project').test,
    'project.test',
  )
  return {
    name: requireString(test.name, 'project.name'),
    environment: requireString(test.environment, 'project.environment'),
    include: requireStringList(test.include, 'project.include'),
    exclude: requireStringList(test.exclude, 'project.exclude'),
  }
}

/** 動的importの結果はunknownとして扱い、不正な設定を黙認しない。 */
export const parseConfig = (value: unknown): CiConfig => {
  const exported = requireRecord(value, 'config module').default
  const test = requireRecord(requireRecord(exported, 'config').test, 'test')
  const coverage = requireRecord(test.coverage, 'coverage')
  if (!Array.isArray(test.projects)) {
    throw new TypeError('test.projects must be an array')
  }
  return {
    projects: test.projects.map(parseProject),
    coverage: {
      include: requireStringList(coverage.include, 'coverage.include'),
      exclude: requireStringList(coverage.exclude, 'coverage.exclude'),
      thresholds: requireRecord(coverage.thresholds, 'coverage.thresholds'),
    },
  }
}

const readConfig = async (root: string): Promise<CiConfig> => {
  const config = pathToFileURL(path.join(root, 'vitest.ci.config.ts'))
  const value: unknown = await import(config.href)
  return parseConfig(value)
}

const readGateFiles = (root: string): ReadonlyMap<string, string> =>
  new Map(
    gateFiles.map((file) => [
      file,
      readFileSync(path.join(root, file), 'utf8'),
    ]),
  )

export type Verification = {
  readonly diagnostics: readonly Diagnostic[]
  readonly testCount: number
  readonly productionCount: number
}

/** テストランナーを起動せず、設定と実ファイルの契約を検証する。 */
export const verifyRepository = async (root: string): Promise<Verification> => {
  const config = await readConfig(root)
  const inventory = collectInventory(root)
  const tests = inventory.filter(isUnitTest)
  const production = inventory.filter(isProduction)
  const lineageValue: unknown = JSON.parse(
    readFileSync(path.join(root, lineagePath), 'utf8'),
  )
  const lineage = resolveLineage(
    parseLineage(lineageValue),
    production,
    config.coverage.exclude,
  )
  const mutation = readFileSync(
    path.join(root, 'vitest.mutation.config.ts'),
    'utf8',
  )
  return {
    diagnostics: [
      ...validateDiscovery(
        tests,
        new Set(inventory),
        config.projects,
        mutation,
      ),
      ...lineage.diagnostics,
      ...validateCoverage(
        config.coverage,
        production,
        inventory,
        lineage.policies,
      ),
      ...validateFixedGates(readGateFiles(root)),
    ],
    testCount: tests.length,
    productionCount: production.length,
  }
}
