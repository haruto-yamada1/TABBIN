import { mutationTargets } from './tools/scripts/mutation-targets.ts'

export default {
  mutate: mutationTargets(),
  // Ratchet measured for Issue #1208 (2026-12-02): the expanded scope scored
  // 85.01% before the survivor-driven test additions and 91.47% after.
  // `break` is fixed at the pre-improvement baseline so the weekly/manual
  // gate fails on regression below it without forcing an unrealistic 100%.
  thresholds: { break: 85, high: 90, low: 85 },
  testRunner: 'vitest',
  plugins: ['@stryker-mutator/vitest-runner'],
  vitest: { configFile: 'vitest.mutation.config.ts', related: true },
  coverageAnalysis: 'perTest',
  concurrency: 1,
  timeoutMS: 5000,
  timeoutFactor: 1.5,
  dryRunTimeoutMinutes: 2,
  tempDirName: '.stryker-tmp',
  cleanTempDir: 'always',
  incremental: false,
  reporters: ['clear-text', 'html', 'json'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  ignorePatterns: [
    // This transpilation-only suite has its own alias config. Stryker 10's
    // tsconfig rewriter uses the removed TypeScript 7 compiler API; it has no
    // references to rewrite here. Normal `compile` still checks all sources.
    '/tsconfig.json',
    '/.wxt/**',
    '/.worktrees/**',
    '/.agents/**',
    '/.codex/**',
    '/.claude/**',
    '/.cursor/**',
    '/.output/**',
    '/coverage/**',
    '/test-results/**',
    '/playwright-report/**',
    '/storybook-static/**',
    '**/.env*',
    '**/*.recovery.json',
  ],
}
