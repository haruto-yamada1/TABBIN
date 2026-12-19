import { readFileSync } from 'node:fs'
import path from 'node:path'

import {
  lineagePath,
  parseLineage,
  resolveLineage,
} from './coverage-lineage.ts'
import { validateCoverage } from './coverage.ts'
import { validateDiscovery } from './discovery.ts'
import { gateFiles, validateFixedGates } from './fixed-gates.ts'
import { collectInventory, isUnitTest } from './inventory.ts'
import type { Diagnostic } from './types.ts'
import { discoverTests } from './vitest-discovery.ts'

const isProduction = (file: string): boolean =>
  file.startsWith('src/') &&
  (file.endsWith('.ts') || file.endsWith('.tsx')) &&
  !isUnitTest(file) &&
  !file.endsWith('.stories.ts') &&
  !file.endsWith('.stories.tsx') &&
  !file.endsWith('.d.ts')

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
  readonly projectCounts: ReadonlyMap<string, number>
  readonly productionCount: number
}

/** テストランナーを起動せず、設定と実ファイルの契約を検証する。 */
export const verifyRepository = (root: string): Verification => {
  const { ci, mutation, coverage } = discoverTests(root)
  const inventory = collectInventory(root)
  const production = inventory.filter(isProduction)
  const lineageValue: unknown = JSON.parse(
    readFileSync(path.join(root, lineagePath), 'utf8'),
  )
  const lineage = resolveLineage(
    parseLineage(lineageValue),
    production,
    coverage.exclude,
  )
  const projectCounts = new Map(
    [...Map.groupBy(ci.files, (spec) => spec.projectName)].map(
      ([name, files]) => [name, files.length],
    ),
  )
  return {
    diagnostics: [
      ...validateDiscovery(inventory, ci, mutation, (file) =>
        readFileSync(path.join(root, file), 'utf8'),
      ),
      ...lineage.diagnostics,
      ...validateCoverage(coverage, production, inventory, lineage.policies),
      ...validateFixedGates(readGateFiles(root), inventory, root),
    ],
    testCount: ci.files.length,
    projectCounts,
    productionCount: production.length,
  }
}
