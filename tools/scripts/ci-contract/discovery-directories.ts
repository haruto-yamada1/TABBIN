export const ignoredOutputDirectories = [
  '.cache',
  '.git',
  '.idea',
  '.output',
  '.stryker-tmp',
  '.temp',
  '.vitest',
  '.worktrees',
  '.wxt',
  'blob-report',
  'coverage',
  'dist',
  'node_modules',
  'playwright-report',
  'storybook-static',
  'test-results',
] as const

export const ignoredLocalDirectories = [
  '.agents',
  '.codex',
  '.cursor',
  '.claude',
  'apm_modules',
  'recordings/academy',
  'reports/mutation',
] as const
