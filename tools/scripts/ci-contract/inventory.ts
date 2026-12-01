import { readdirSync } from 'node:fs'
import path from 'node:path'

import {
  ignoredNestedDirectories,
  ignoredRootDirectories,
} from './discovery-directories.ts'

const nestedDirectories = new Set<string>(ignoredNestedDirectories)
const rootDirectories = new Set<string>(ignoredRootDirectories)

const collectFiles = (root: string, dir: string): string[] =>
  readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(
    (entry) => {
      const relative = dir ? `${dir}/${entry.name}` : entry.name
      if (!entry.isDirectory()) {
        return [relative]
      }
      return nestedDirectories.has(entry.name) || rootDirectories.has(relative)
        ? []
        : collectFiles(root, relative)
    },
  )

export const collectInventory = (root: string): string[] =>
  collectFiles(root, '').toSorted()

export const isUnitTest = (file: string): boolean => /\.test\.tsx?$/.test(file)

const specialTests = new Map([
  ['tests-examples/demo-todo-app.spec.ts', 'Playwright example (manual)'],
  ['e2e/initial-loads.benchmark.spec.ts', 'Playwright (initial loads)'],
  [
    'e2e/performance-budget.benchmark.spec.ts',
    'Playwright (performance budget)',
  ],
  [
    'e2e/rendering-performance.benchmark.spec.ts',
    'Playwright (rendering performance)',
  ],
  ['tools/ci-audit/install.test.mjs', 'node:test (ci:test)'],
  [
    'tools/scripts/ci-contract/package-scripts.integration.test.ts',
    'node:test (test:vitest-ci-contract)',
  ],
  [
    'tools/scripts/vitest-ci-contract.integration.test.ts',
    'node:test (test:vitest-ci-contract)',
  ],
  ['tests/profile/saved-tabs-profiler.test.ts', 'profiling (harness:profile)'],
])

export const testOwner = (file: string): string | undefined => {
  const special = specialTests.get(file)
  if (special) {
    return special
  }
  if (
    /^e2e\/.*\.(?:extension|story)\.spec\.ts$/.test(file) ||
    /^e2e\/firefox\.extension\.[^/]+\.spec\.ts$/.test(file) ||
    /^e2e\/(?:indexeddb\/.*\.spec\.ts|visual\/[^/]+\.visual\.spec\.ts)$/.test(
      file,
    )
  ) {
    return 'Playwright'
  }
  if (/\.stories\.(?:js|jsx|mjs|ts|tsx)$/.test(file)) {
    return 'Storybook'
  }
  if (
    /^evals\/codex-issues\/cases\/[^/]+\/hidden(?:-ui)?\.test\.txt$/.test(file)
  ) {
    return 'Codex issue evaluation fixture'
  }
  if (/(?:^|\/)__snapshots__\/[^/]+\.snap$/.test(file)) {
    return 'Vitest snapshot'
  }
  if (isUnitTest(file)) {
    return 'Vitest'
  }
  return /\.(?:test|spec)(?:-d)?(?:\.[^/]+)?$|(?:^|\/)__tests__\//.test(file)
    ? 'unknown'
    : undefined
}
