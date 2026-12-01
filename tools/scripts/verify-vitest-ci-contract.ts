import path from 'node:path'
import { parseArgs } from 'node:util'

import { verifyRepository } from './ci-contract/repository.ts'

/**
 * Vitestのテスト検出に依存しないCI契約の入口。
 *
 * @example
 * node tools/scripts/verify-vitest-ci-contract.ts --root /path/to/repository
 */
const main = async (): Promise<void> => {
  const started = performance.now()
  const { values } = parseArgs({
    options: { root: { type: 'string' } },
  })
  const root = path.resolve(
    values.root ?? path.resolve(import.meta.dirname, '..', '..'),
  )
  const result = await verifyRepository(root)
  for (const issue of result.diagnostics) {
    console.error(`[${issue.code}] ${issue.path}: ${issue.message}`)
  }
  const elapsed = Math.round(performance.now() - started)
  if (result.diagnostics.length > 0) {
    console.error(
      `CI contract failed (${result.diagnostics.length} violations)`,
    )
    process.exitCode = 1
    return
  }
  const projects = [...result.projectCounts]
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([name, count]) => `${name}=${count}`)
    .join(', ')
  console.log(
    `CI contract verified (${result.testCount} unit test files: ${projects}, ${result.productionCount} production files, ${elapsed} ms)`,
  )
}

try {
  await main()
} catch (error) {
  console.error('[repository-error]', error)
  process.exitCode = 1
}
