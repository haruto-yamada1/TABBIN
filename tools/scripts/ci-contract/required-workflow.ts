import { diagnostic, isRecord } from './types.ts'
import type { Diagnostic } from './types.ts'

const workflowPath = '.github/workflows/ci.yml'
const requiredCommands: Readonly<Record<string, readonly string[]>> = {
  'lint-typecheck': [
    'bun run verify:storage-writer-inventory',
    'bun run verify:vitest-ci-contract',
    'bun run test:vitest-ci-contract',
    'bun run academy:check',
    'bun run compile',
    'bun run format:check',
    'bun run lint',
    'bun run knip',
    'bun run arch:check',
    'bun run secretlint',
  ],
  coverage: ['bun run test:coverage'],
  'build-artifacts': [
    'bun run zip',
    'bun run zip:firefox',
    'bun run verify:production-network-policy',
    'bun run verify:production-logging',
    'bun run e2e:release',
  ],
  'indexeddb-browser-semantics': ['bun run test:indexeddb:browsers'],
  'e2e-accessibility': ['bun run e2e:a11y'],
  'firefox-native-release': ['bun run test:firefox:indexeddb-smoke'],
  'storybook-visual': ['bun run test:visual --repeat-each=3'],
  'run-tests': ['test "$COVERAGE_RESULT" = success'],
}

const requiredNames: Readonly<Record<string, string>> = {
  'lint-typecheck': 'Lint & Type Check',
  coverage: 'Coverage Thresholds',
  'run-tests': 'Run Vitest Tests',
  'verify-build': 'Verify Build',
}

const notCancelled = '${{ !cancelled() }}'

const hasRequiredStep = (steps: unknown, command: string): boolean =>
  Array.isArray(steps) &&
  steps.some(
    (step: unknown) =>
      isRecord(step) &&
      step.run === command &&
      step.if === undefined &&
      step['continue-on-error'] === undefined &&
      step.shell === undefined,
  )

const verifyJob = (
  name: string,
  job: unknown,
  commands: readonly string[],
): Diagnostic[] => {
  if (!isRecord(job)) {
    return []
  }
  const issues: Diagnostic[] = []
  const expectedCondition = name === 'run-tests' ? notCancelled : undefined
  if (
    job.if !== expectedCondition ||
    job['continue-on-error'] !== undefined
  ) {
    issues.push(diagnostic('gate-job-condition', workflowPath, name))
  }
  for (const command of commands) {
    if (!hasRequiredStep(job.steps, command)) {
      issues.push(diagnostic('gate-required-step', workflowPath, name + ': ' + command))
    }
  }
  return issues
}

/**
 * 必須 step の削除・条件付き実行と集約 job の失敗伝播を検出する。
 * GitHub 式は任意に評価せず、承認済みの条件とコマンドだけを許可する。
 */
export const validateRequiredWorkflow = (
  jobs: Readonly<Record<string, unknown>>,
): Diagnostic[] => {
  const issues = Object.entries(requiredCommands).flatMap(([name, commands]) =>
    verifyJob(name, jobs[name], commands),
  )
  for (const [id, name] of Object.entries(requiredNames)) {
    const job = jobs[id]
    if (isRecord(job) && job.name !== name) {
      issues.push(diagnostic('gate-job-name', workflowPath, id))
    }
  }
  const runTests = jobs['run-tests']
  if (isRecord(runTests)) {
    const validNeeds =
      Array.isArray(runTests.needs) &&
      runTests.needs.length === 1 &&
      runTests.needs[0] === 'coverage'
    const validEnv =
      Array.isArray(runTests.steps) &&
      runTests.steps.some(
        (step: unknown) =>
          isRecord(step) &&
          step.run === 'test "$COVERAGE_RESULT" = success' &&
          isRecord(step.env) &&
          step.env.COVERAGE_RESULT === '${{ needs.coverage.result }}',
      )
    if (!validNeeds || !validEnv) {
      issues.push(diagnostic('gate-failure-propagation', workflowPath, 'run-tests'))
    }
  }
  return issues
}
