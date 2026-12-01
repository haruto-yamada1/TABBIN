import { diagnostic, isRecord } from './types.ts'
import type { Diagnostic } from './types.ts'

const baselinePath = 'docs/testing/performance-budget-baseline.json'

// レポート実装とは独立した、承認済みの計測対象とサンプル数。
const requiredIds = [
  ...['initial', 'search', 'category-switch'].flatMap((scenario) =>
    [1000, 10000].flatMap((size) =>
      ['domain', 'custom'].map((mode) => `${scenario}/${size}/${mode}`),
    ),
  ),
  ...[1000, 10000].map((size) => `bulk-open/${size}/backgroundTabs`),
]

/** baseline の観測時間ではなく、対象 matrix の欠落と重複を拒否する。 */
export const validatePerformanceBaseline = (
  baseline: Readonly<Record<string, unknown>>,
): Diagnostic[] => {
  const fail = (message: string): Diagnostic =>
    diagnostic('gate-performance', baselinePath, message)

  if (!Array.isArray(baseline.cases)) {
    return [fail('Missing performance case matrix')]
  }
  const seen = new Set<string>()
  const issues: Diagnostic[] = []
  for (const entry of baseline.cases as unknown[]) {
    if (!isRecord(entry) || typeof entry.id !== 'string') {
      issues.push(fail('Invalid performance case'))
      continue
    }
    if (seen.has(entry.id) || !requiredIds.includes(entry.id)) {
      issues.push(fail('Duplicate or unknown case: ' + entry.id))
    }
    seen.add(entry.id)
    const [scenario, size, mode] = entry.id.split('/')
    if (
      entry.scenario !== scenario ||
      entry.size !== Number(size) ||
      entry.mode !== mode ||
      entry.count !== 3
    ) {
      issues.push(fail('Invalid case dimensions or repeats: ' + entry.id))
    }
  }
  for (const id of requiredIds) {
    if (!seen.has(id)) {
      issues.push(fail('Missing required case: ' + id))
    }
  }
  return issues
}
