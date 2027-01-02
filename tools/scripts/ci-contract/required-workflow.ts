import { diagnostic, isRecord } from './types.ts'
import type { Diagnostic } from './types.ts'

const workflowPath = '.github/workflows/ci.yml'
type Command = {
  readonly run: string
  readonly if?: string
  readonly shell?: string
  readonly env?: Readonly<Record<string, string>>
}
type JobContract = {
  readonly id: string
  readonly name: string
  readonly condition: string | null
  readonly needs: readonly string[]
  readonly tolerated: boolean
  readonly commands: readonly Command[]
  readonly permissions?: Readonly<Record<string, string>>
}

/** 承認済みの必須実行入口。複数行の環境構築は既存CI auditに委ねる。 */
const approvedJobs: readonly JobContract[] = [
  {
    id: 'lint-typecheck',
    name: 'Lint & Type Check',
    condition: null,
    needs: [],
    tolerated: false,
    commands: [
      {
        run: 'bun run verify:toolchain-versions',
      },
      {
        run: 'bun install --frozen-lockfile',
      },
      {
        run: 'bun run security:audit',
        if: `\${{ github.event_name != 'pull_request' }}`,
      },
      {
        run: "git rev-parse --verify --quiet 'HEAD^2' > /dev/null\ngit show 'HEAD^1:bun.lock' > \"$RUNNER_TEMP/base-bun.lock\"\n",
        if: `\${{ github.event_name == 'pull_request' }}`,
      },
      {
        run: 'bun run security:audit:pr',
        if: `\${{ github.event_name == 'pull_request' }}`,
        env: { BASE_LOCK: `\${{ runner.temp }}/base-bun.lock` },
      },
      {
        run: 'bun run verify:firefox-source',
      },
      {
        run: 'bun run verify:tooling-dependencies',
      },
      {
        run: 'bun run verify:storage-writer-inventory',
      },
      {
        run: 'bun run verify:vitest-ci-contract',
      },
      {
        run: 'bun run test:vitest-ci-contract',
      },
      {
        run: 'bun run academy:check',
      },
      {
        run: 'bun run compile',
      },
      {
        run: 'bun run format:check',
      },
      {
        run: 'bun run lint',
      },
      {
        run: 'bun run validate:html',
      },
      {
        run: 'bun run knip',
      },
      {
        run: 'bun run check:duplication',
      },
      {
        run: 'bun run arch:check',
      },
      {
        run: 'bun run secretlint',
      },
    ],
  },
  {
    id: 'build-artifacts',
    name: 'Build Extension Artifacts',
    condition: null,
    needs: [],
    tolerated: false,
    commands: [
      {
        run: 'bun run verify:toolchain-versions',
      },
      {
        run: 'bun install --frozen-lockfile',
      },
      {
        run: 'bun run zip',
      },
      {
        run: 'bun run zip:firefox',
      },
      {
        run: 'bun run academy:check .output/chrome-mv3 .output/firefox-mv2 .output/*-chrome.zip .output/*-firefox.zip',
      },
      {
        run: 'bun run verify:third-party-license-zips',
      },
      {
        run: 'bunx playwright install --with-deps chromium firefox',
      },
      {
        run: 'bun run size:loads',
      },
      {
        run: 'bun run size:report',
      },
      {
        run: 'bun run verify:app-version',
      },
      {
        run: 'bun run verify:persistence-release-compatibility',
      },
      {
        run: 'bun run verify:production-network-policy',
      },
      {
        run: 'bun run verify:production-logging',
      },
      {
        run: 'bun run verify:firefox-artifact',
      },
      {
        run: 'bun run e2e:release',
      },
      {
        run: 'bun run test:production-artifact-upgrade',
      },
    ],
  },
  {
    id: 'verify-build',
    name: 'Verify Build',
    condition: `\${{ !cancelled() }}`,
    needs: ['build-artifacts', 'firefox-native-release'],
    tolerated: false,
    commands: [
      {
        run: 'if [[ "$BUILD_RESULT" != success || "$FIREFOX_RESULT" != success ]]; then\n  printf \'::error::Build, Chromium release checks (%s) and native Firefox release checks (%s) must pass.\\n\' "$BUILD_RESULT" "$FIREFOX_RESULT"\n  exit 1\nfi\n',
        env: {
          BUILD_RESULT: `\${{ needs.build-artifacts.result }}`,
          FIREFOX_RESULT: `\${{ needs.firefox-native-release.result }}`,
        },
      },
    ],
  },
  {
    id: 'run-tests',
    name: 'Run Vitest Tests',
    condition: `\${{ !cancelled() }}`,
    needs: ['coverage'],
    tolerated: false,
    commands: [
      {
        run: 'test "$COVERAGE_RESULT" = success',
        env: {
          COVERAGE_RESULT: `\${{ needs.coverage.result }}`,
        },
      },
    ],
  },
  {
    id: 'coverage',
    name: 'Coverage Thresholds',
    condition: null,
    needs: [],
    tolerated: false,
    commands: [
      {
        run: 'bun run verify:toolchain-versions',
      },
      {
        run: 'bun install --frozen-lockfile',
      },
      {
        run: 'bun run test:coverage',
      },
    ],
  },
  {
    id: 'indexeddb-browser-semantics',
    name: 'IndexedDB Browser Semantics',
    condition: null,
    needs: [],
    tolerated: false,
    commands: [
      {
        run: 'bun run verify:toolchain-versions',
      },
      {
        run: 'bun install --frozen-lockfile',
      },
      {
        run: 'bunx playwright install --with-deps chromium firefox',
      },
      {
        run: 'bun run test:indexeddb:browsers',
      },
      {
        run: 'bunx playwright test --project=extension e2e/persistence-worker-restart.extension.spec.ts --output=test-results/mv3-worker',
      },
      {
        run: 'bun tools/testing/check-flake-evidence.ts test-results',
        if: `\${{ !cancelled() }}`,
      },
    ],
  },
  {
    id: 'e2e-accessibility',
    name: 'E2E Accessibility (axe)',
    condition: null,
    needs: [],
    tolerated: false,
    commands: [
      {
        run: 'bun run verify:toolchain-versions',
      },
      {
        run: 'bun install --frozen-lockfile',
      },
      {
        run: 'bunx playwright install --with-deps chromium',
      },
      {
        run: 'bun run e2e:a11y',
      },
      {
        run: 'bun tools/testing/check-flake-evidence.ts test-results',
        if: `\${{ !cancelled() }}`,
      },
    ],
  },
  {
    id: 'firefox-extension-smoke',
    name: 'Firefox Extension Smoke',
    condition: "github.event_name == 'workflow_dispatch'",
    needs: [],
    tolerated: false,
    commands: [
      {
        run: 'bun run verify:toolchain-versions',
      },
      {
        run: 'bun install --frozen-lockfile',
      },
      {
        run: 'bunx playwright install --with-deps firefox',
      },
      {
        run: 'bun run build:firefox',
      },
      {
        run: 'bun run verify:firefox-artifact',
      },
      {
        run: 'bun run test:firefox:smoke',
      },
      {
        run: 'bun tools/testing/check-flake-evidence.ts test-results',
        if: `\${{ !cancelled() }}`,
      },
    ],
  },
  {
    id: 'firefox-native-release',
    name: 'Firefox Native Release Smoke',
    condition: null,
    needs: [],
    tolerated: false,
    commands: [
      {
        run: 'bun run verify:toolchain-versions',
      },
      {
        run: 'bun install --frozen-lockfile',
      },
      {
        run: 'bunx playwright install --with-deps firefox',
      },
      {
        run: 'bun run test:firefox:indexeddb-smoke',
      },
      {
        run: 'bun tools/scripts/firefox-link-capture-smoke.ts',
      },
    ],
  },
  {
    id: 'performance-budget',
    name: 'Saved Tabs Performance Budget',
    condition: null,
    needs: [],
    tolerated: false,
    commands: [
      {
        run: 'bun run verify:toolchain-versions',
      },
      {
        run: 'bun install --frozen-lockfile',
      },
      {
        run: 'bunx playwright install --with-deps chromium',
      },
      {
        run: 'xvfb-run -a bun run perf:budget',
      },
      {
        run: 'bun run perf:report --input test-results/budget --output reports/performance-budget --baseline docs/testing/performance-budget-baseline.json',
        if: `\${{ !cancelled() }}`,
      },
    ],
  },
  {
    id: 'storybook-visual',
    name: 'Storybook Visual Regression',
    condition: null,
    needs: [],
    tolerated: false,
    commands: [
      {
        run: 'bun run verify:toolchain-versions',
      },
      {
        run: 'bun install --frozen-lockfile',
      },
      {
        run: 'chown "$(id -u):$(id -g)" /github/home',
      },
      {
        run: 'bun run test:visual --repeat-each=3',
      },
    ],
  },
  {
    id: 'flake-diagnostics',
    name: 'Flaky Test Diagnostics',
    condition: `\${{ !cancelled() }}`,
    needs: [
      'coverage',
      'indexeddb-browser-semantics',
      'e2e-accessibility',
      'firefox-extension-smoke',
    ],
    tolerated: true,
    permissions: { contents: 'read', actions: 'read' },
    commands: [
      {
        run: 'bun run verify:toolchain-versions',
      },
      {
        run: 'bun install --frozen-lockfile --ignore-scripts',
      },
      {
        run: 'bun tools/testing/fetch-flake-history.ts reports/flakes/history',
      },
      {
        run: 'bun tools/testing/report-flakes.ts --current reports/flakes/current --history reports/flakes/history --output reports/flakes',
        if: `\${{ !cancelled() }}`,
      },
    ],
  },
]

const issue = (code: string, message: string): Diagnostic =>
  diagnostic(code, workflowPath, message)

const sameList = (actual: unknown, expected: readonly string[]): boolean => {
  if (actual === undefined) {
    return expected.length === 0
  }
  const list = typeof actual === 'string' ? [actual] : actual
  return (
    Array.isArray(list) &&
    list.length === expected.length &&
    expected.every((value) => list.includes(value))
  )
}

const hasEnv = (
  step: Readonly<Record<string, unknown>>,
  expected: Readonly<Record<string, string>> | undefined,
): boolean => {
  if (expected === undefined) {
    return true
  }
  const env = step.env
  return (
    isRecord(env) &&
    Object.entries(expected).every(([key, value]) => env[key] === value)
  )
}

const findStepIndex = (
  values: readonly unknown[],
  command: Command,
  after: number,
): number =>
  values.findIndex(
    (step, i) =>
      i > after &&
      isRecord(step) &&
      step.run === command.run &&
      step.if === command.if &&
      step.shell === command.shell &&
      step['continue-on-error'] === undefined &&
      hasEnv(step, command.env),
  )

const checkCommands = (
  id: string,
  steps: unknown,
  commands: readonly Command[],
): Diagnostic[] => {
  const values: unknown[] = Array.isArray(steps) ? steps : []
  let previous = -1
  const issues: Diagnostic[] = []
  for (const command of commands) {
    const index = findStepIndex(values, command, previous)
    if (index === -1) {
      issues.push(issue('gate-required-step', `${id}: ${command.run}`))
    } else {
      previous = index
    }
  }
  return issues
}

const samePermissions = (
  actual: unknown,
  expected: Readonly<Record<string, string>> | undefined,
): boolean => {
  if (expected === undefined) {
    return actual === undefined
  }
  return (
    isRecord(actual) &&
    Object.keys(actual).length === Object.keys(expected).length &&
    Object.entries(expected).every(([key, value]) => actual[key] === value)
  )
}

const verifyJob = (expected: JobContract, job: unknown): Diagnostic[] => {
  if (!isRecord(job)) {
    return [issue('gate-job', expected.id)]
  }
  const issues: Diagnostic[] = []
  if (job.name !== expected.name) {
    issues.push(issue('gate-job-name', expected.id))
  }
  if (
    (job.if ?? null) !== expected.condition ||
    job['continue-on-error'] !== (expected.tolerated ? true : undefined) ||
    !sameList(job.needs, expected.needs) ||
    job.defaults !== undefined
  ) {
    issues.push(issue('gate-job-condition', expected.id))
  }
  // zizmor の excessive-permissions fixture は workflow 単位の write-all のみで、
  // job 単位の権限付与 (例: contents: write) を拒否する保証がないため、
  // 必須 job の permissions はこの契約で直接照合する。
  if (!samePermissions(job.permissions, expected.permissions)) {
    issues.push(issue('gate-job-permissions', expected.id))
  }
  return [
    ...issues,
    ...checkCommands(expected.id, job.steps, expected.commands),
  ]
}

/** YAML の job/step を構造で照合し、required check の失敗伝播も検査する。 */
export const validateRequiredWorkflow = (
  jobs: Readonly<Record<string, unknown>>,
): Diagnostic[] => {
  const issues = approvedJobs.flatMap((expected) =>
    verifyJob(expected, jobs[expected.id]),
  )
  // 失敗伝播 env (COVERAGE_RESULT / BUILD_RESULT / FIREFOX_RESULT) は
  // approvedJobs の Command.env として、run / if / shell / continue-on-error と
  // 同一 step で照合する (checkCommands)。別 step の env では受理しない。
  if (
    !sameList(
      isRecord(jobs['run-tests']) ? jobs['run-tests'].needs : undefined,
      ['coverage'],
    )
  ) {
    issues.push(issue('gate-failure-propagation', 'run-tests'))
  }
  return issues
}

export const validateWorkflowTriggers = (
  workflow: Readonly<Record<string, unknown>>,
): Diagnostic[] => {
  const triggers = workflow.on
  const permissions = workflow.permissions
  if (
    !isRecord(triggers) ||
    !isRecord(triggers.push) ||
    !sameList(triggers.push.branches, ['main', 'develop']) ||
    Object.keys(triggers.push).length !== 1 ||
    triggers.pull_request !== null ||
    triggers.workflow_dispatch !== null ||
    workflow.defaults !== undefined ||
    !isRecord(permissions) ||
    permissions.contents !== 'read' ||
    Object.keys(permissions).length !== 1
  ) {
    return [
      issue(
        'gate-workflow-trigger',
        'CI triggers, defaults or permissions changed',
      ),
    ]
  }
  return []
}
