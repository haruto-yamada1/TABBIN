import { writeFileSync } from 'node:fs'

import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
} from '@playwright/test/reporter'

// --list と各 shard の実行結果を同じ形式で照合する。ログや添付は保存しない。
export default class FullE2EReporter implements Reporter {
  private suite?: Suite
  private shard: number | undefined

  onBegin(config: FullConfig, suite: Suite): void {
    this.suite = suite
    this.shard = config.shard?.current
  }

  async onEnd(result: FullResult): Promise<{ status: FullResult['status'] }> {
    const tests = this.suite?.allTests() ?? []
    const shard = this.shard
    const listed = process.env.E2E_LIST_ONLY === 'true'
    if (tests.length === 0 || listed !== (shard === undefined)) {
      console.error(
        'Full E2E requires a non-empty suite and a shard or listing mode.',
      )
      return { status: 'failed' }
    }

    const entries = tests
      .filter(
        (test) =>
          listed ||
          (test.expectedStatus === 'passed' &&
            test.results.at(-1)?.status === 'passed'),
      )
      .map((test) => JSON.stringify([test.id, ...test.titlePath()]))
    const output = shard === undefined ? 'expected.txt' : `shard-${shard}.txt`
    writeFileSync(output, entries.map((entry) => `${entry}\n`).join(''))
    if (entries.length !== tests.length) {
      console.error(
        `Only ${entries.length} of ${tests.length} E2E tests completed successfully.`,
      )
      return { status: 'failed' }
    }
    return { status: result.status }
  }
}
