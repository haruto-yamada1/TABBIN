// 依存関係や内部キャッシュは、どの階層にあっても走査対象外とする。
export const ignoredNestedDirectories = [
  '.cache',
  '.git',
  '.idea',
  '.output',
  '.stryker-tmp',
  '.temp',
  '.vitest',
  '.worktrees',
  '.wxt',
  'node_modules',
] as const

// 生成物・ローカルツールはルート相対パスで除外する。
// ソース配下の同名ディレクトリまで除外すると、正規テストを見落とす。
export const ignoredRootDirectories = [
  '.agents',
  '.codex',
  '.cursor',
  '.claude',
  'apm_modules',
  'blob-report',
  'coverage',
  'dist',
  'playwright-report',
  'recordings/academy',
  'reports/mutation',
  'storybook-static',
  'test-results',
] as const
