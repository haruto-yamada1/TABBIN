import path from 'node:path'

import { defineConfig } from 'vitest/config'

import {
  ignoredNestedDirectories,
  ignoredRootDirectories,
} from './tools/scripts/ci-contract/discovery-directories.ts'

const dirname = import.meta.dirname

const alias = {
  '@': path.resolve(dirname, './src'),
}

const sharedExclude = [
  ...ignoredNestedDirectories.map((dir) => `**/${dir}/**`),
  ...ignoredRootDirectories.map((dir) => `${dir}/**`),
  '**/e2e/**',
  '**/*.spec.ts',
  '**/*.spec.tsx',
  'tests/profile/**',
  'tools/scripts/vitest-ci-contract.integration.test.ts',
  'tools/scripts/ci-contract/package-scripts.integration.test.ts',
  'tests-examples/**',
]

// Keep only the existing DOM .test.ts assignments. New DOM .ts tests
// can use .dom.test.ts to carry the assignment across directory changes.
const legacyDomTests = [
  'src/components/ai-elements/code-block.test.ts',
  'src/components/ui/undo-toast.test.ts',
  'src/contexts/saved-tabs/presentation/app/SavedTabsApp.bundle.test.ts',
  'src/contexts/saved-tabs/presentation/app/handlers/useProjectMoveHandlers.test.ts',
  'src/contexts/saved-tabs/presentation/app/handlers/useSelectedSavedTabsDeletion.test.ts',
  'src/contexts/saved-tabs/presentation/app/handlers/useTabOpeningHandlers.test.ts',
  'src/contexts/saved-tabs/presentation/app/savedTabsProfiler.test.ts',
  'src/contexts/saved-tabs/presentation/lib/scroll-controls.test.ts',
  'src/contexts/saved-tabs/presentation/services/modeSyncService.test.ts',
  'src/entrypoints/options/index.test.ts',
  'src/entrypoints/saved-tabs/main.test.ts',
  'src/entrypoints/shared/legacyRedirect.test.ts',
  'src/features/ai-chat/hooks/useSharedAiChatHistory.test.ts',
  'src/features/options/ImportFileDialog.test.ts',
  'src/lib/storybook/browser-mocks.test.ts',
]

// Vitest 5 inline projects inherit this root config by default. Keep each
// file's module registry isolated so vi.mock() cannot leak into other files.
// Global browser/storage state is also reset by setup-global-state.ts.
const sharedSetupFiles = [
  './src/test/setup-console.ts',
  './src/test/setup-global-state.ts',
]

export default defineConfig({
  resolve: {
    alias,
  },
  test: {
    ...(process.env.FLAKE_REPORT_PATH
      ? {
          reporters: ['default', './tools/testing/vitest-flake-reporter.ts'],
          runner: './tools/testing/vitest-flake-runner.ts',
        }
      : {}),
    coverage: {
      // Include every production source file in the denominator, even
      // files no test imports yet, so a newly added or moved module
      // cannot silently escape coverage (Issue #1207). Test, story and
      // fixture files are removed again by the exclude list below and
      // by Vitest's own test-file handling.
      include: ['src/**/*.{ts,tsx}'],
      // Coverage thresholds — see docs/testing/coverage-thresholds.md
      //
      // Global thresholds are set deliberately below current coverage (~97%
      // statements/lines, ~92% branches, ~98% functions) to give a buffer for
      // normal fluctuation while catching significant regressions.
      //
      // Per-glob thresholds protect critical domains (storage, background,
      // import-export, ai-chat, i18n) with tighter floors so a drop in these
      // areas is detected even when global coverage stays above the floor.
      // Thresholds were calibrated from the coverage baseline measured in #679
      // and should be revisited when coverage improves.
      thresholds: {
        // Global floor — catches project-wide coverage erosion.
        statements: 90,
        branches: 85,
        functions: 90,
        lines: 90,

        // Critical storage layer — tab/URL/project persistence.
        'src/lib/storage/**': {
          statements: 95,
          branches: 88,
          functions: 90,
          lines: 95,
        },
        'src/contexts/settings/domain/UserSettingsSchema.ts': {
          statements: 95,
          branches: 88,
          functions: 90,
          lines: 95,
        },
        'src/contexts/settings/**': {
          statements: 95,
          branches: 88,
          functions: 90,
          lines: 95,
        },
        'src/contexts/settings/application/readSettings.ts': {
          statements: 95,
          branches: 88,
          functions: 90,
          lines: 95,
        },
        'src/contexts/settings/public-api.ts': {
          statements: 95,
          branches: 88,
          functions: 90,
          lines: 95,
        },
        // Background service logic — alarms, notifications, expired tabs.
        'src/contexts/extension-runtime/domain/capturePlan.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/extension-runtime/domain/dragPolicy.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/extension-runtime/domain/expiryPolicy.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/lib/background/**': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/extension-runtime/**': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        // #1199 の lineage successor を exact pattern で pinning する。
        // glob だけでは合算で floor を満たせてしまうため、移行先 file を
        // 個別に同 floor で登録する（coverage-lineage.json 参照）。
        'src/contexts/extension-runtime/application/BackgroundMessageDispatcher.ts':
          {
            statements: 95,
            branches: 90,
            functions: 95,
            lines: 95,
          },
        'src/contexts/extension-runtime/application/handlers/aiChatMessageHandler.ts':
          {
            statements: 95,
            branches: 90,
            functions: 95,
            lines: 95,
          },
        'src/contexts/extension-runtime/application/handlers/captureMessageHandler.ts':
          {
            statements: 95,
            branches: 90,
            functions: 95,
            lines: 95,
          },
        'src/contexts/extension-runtime/application/handlers/dragMessageHandler.ts':
          {
            statements: 95,
            branches: 90,
            functions: 95,
            lines: 95,
          },
        'src/contexts/extension-runtime/application/handlers/expiryMessageHandler.ts':
          {
            statements: 95,
            branches: 90,
            functions: 95,
            lines: 95,
          },
        'src/contexts/extension-runtime/application/handlers/savedTabsMessageHandler.ts':
          {
            statements: 95,
            branches: 90,
            functions: 95,
            lines: 95,
          },
        'src/contexts/extension-runtime/infrastructure/chrome/ChromeMessagingPort.ts':
          {
            statements: 95,
            branches: 90,
            functions: 95,
            lines: 95,
          },
        'src/contexts/extension-runtime/infrastructure/chrome/ChromeNotificationPort.ts':
          {
            statements: 95,
            branches: 90,
            functions: 95,
            lines: 95,
          },
        'src/app/composition/backgroundMessageListener.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/app/composition/backgroundNotification.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        // Import/export flows — user data round-trip integrity.
        'src/contexts/backup/**': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/backup/application/BackupMapper.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/backup/application/BackupV2ExportSelection.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/backup/application/BackupV2ImportDiff.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/backup/application/BackupV2Inspector.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/backup/application/BackupV2ResourceUsage.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/backup/application/BackupV2Schema.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/backup/application/ExportBackupV2UseCase.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/backup/application/BackupImportError.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/backup/application/backupExportOmission.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/backup/application/backupImportAutoDelete.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/backup/application/backupImportPreflight.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/backup/application/backupReadability.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/backup/application/RecoverySnapshotContracts.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/backup/application/recoverySnapshotValidation.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/backup/application/ImportBackupV2UseCase.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/backup/application/PreImportRecoverySnapshotService.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/domain/conversation.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/application/services/ConversationHistoryService.ts':
          {
            statements: 95,
            branches: 90,
            functions: 95,
            lines: 95,
          },
        'src/contexts/ai-chat/application/ports/ConversationHistoryRepositoryPort.ts':
          {
            statements: 95,
            branches: 90,
            functions: 95,
            lines: 95,
          },
        'src/contexts/ai-chat/domain/storedConversation.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/infrastructure/IndexedDbConversationHistoryRepository.ts':
          {
            statements: 95,
            branches: 90,
            functions: 95,
            lines: 95,
          },
        'src/contexts/analytics/domain/analytics.ts': {
          statements: 95,
          branches: 88,
          functions: 90,
          lines: 95,
        },
        'src/contexts/analytics/domain/analyticsChart.ts': {
          statements: 95,
          branches: 88,
          functions: 90,
          lines: 95,
        },
        'src/contexts/analytics/domain/analyticsDefaults.ts': {
          statements: 95,
          branches: 88,
          functions: 90,
          lines: 95,
        },
        'src/contexts/analytics/domain/analyticsFilters.ts': {
          statements: 95,
          branches: 88,
          functions: 90,
          lines: 95,
        },
        'src/contexts/analytics/domain/analyticsLabels.ts': {
          statements: 95,
          branches: 88,
          functions: 90,
          lines: 95,
        },
        'src/contexts/analytics/domain/analyticsModel.ts': {
          statements: 95,
          branches: 88,
          functions: 90,
          lines: 95,
        },
        'src/contexts/analytics/domain/analyticsPresets.ts': {
          statements: 95,
          branches: 88,
          functions: 90,
          lines: 95,
        },
        'src/contexts/analytics/domain/analyticsQuery.ts': {
          statements: 95,
          branches: 88,
          functions: 90,
          lines: 95,
        },
        'src/contexts/analytics/application/services/SavedAnalyticsViewsService.ts':
          {
            statements: 95,
            branches: 88,
            functions: 90,
            lines: 95,
          },
        'src/contexts/analytics/infrastructure/IndexedDbAnalyticsViewsRepository.ts':
          {
            statements: 95,
            branches: 88,
            functions: 90,
            lines: 95,
          },
        'src/contexts/analytics/public-api.ts': {
          statements: 95,
          branches: 88,
          functions: 90,
          lines: 95,
        },
        'src/contexts/analytics/**': {
          statements: 95,
          branches: 88,
          functions: 90,
          lines: 95,
        },
        // Import/export flows — user data round-trip integrity.
        'src/features/options/lib/import-export/**': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        // AI chat core logic — route parsing, history management.
        'src/features/ai-chat/lib/**': {
          statements: 95,
          branches: 85,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/**': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/domain/conversationSearch.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/public-api.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/application/ports/AiChatToolPort.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/application/ports/LlmProviderPort.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/application/ports/SavedUrlReadPort.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/application/services/RunAiChatService.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/domain/aiChatError.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/domain/chartSpec.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/domain/organizationProposal.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/domain/savedUrlQuery.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/domain/toolTrace.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/domain/untrustedSavedUrlData.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/app/composition/aiChatTools.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/infrastructure/AiChatToolSet.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        'src/contexts/ai-chat/infrastructure/OllamaLlmProvider.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
        // i18n — language detection, provider, translation utils.
        'src/features/i18n/**': {
          statements: 90,
          branches: 75,
          functions: 95,
          lines: 90,
        },
        // Saved Tabs Context layers (Issue #1207) — owner/layer floors so
        // the migrated persistence and domain code keeps a tight floor
        // after leaving the legacy src/lib paths. Calibrated a few
        // points below the full-denominator baseline measured in #1207
        // (domain 96.7/90.6/98.3/96.5, application 97.7/91.5/98.5/97.7,
        // persistence 91.4/91.8/93.8/91.9, presentation
        // 91.7/84.7/91.5/91.8 for statements/branches/functions/lines).
        'src/contexts/saved-tabs/domain/**': {
          statements: 92,
          branches: 85,
          functions: 95,
          lines: 92,
        },
        'src/contexts/saved-tabs/application/**': {
          statements: 93,
          branches: 86,
          functions: 94,
          lines: 93,
        },
        'src/contexts/saved-tabs/infrastructure/browser/NotificationPort.ts': {
          statements: 93,
          branches: 86,
          functions: 94,
          lines: 93,
        },
        'src/contexts/saved-tabs/infrastructure/persistence/**': {
          statements: 87,
          branches: 86,
          functions: 89,
          lines: 87,
        },
        'src/contexts/saved-tabs/presentation/**': {
          statements: 87,
          branches: 79,
          functions: 87,
          lines: 87,
        },
      },
      exclude: [
        '**/.worktrees/**',
        // Browser fixtures are E2E-only even when imported by filming tool tests.
        'e2e/**',
        '.storybook/**',
        '**/*.stories.ts',
        '**/*.stories.tsx',
        // Test-only compatibility fixtures are exercised through their consumers;
        // they are not production modules and must not dilute production thresholds.
        '**/*.fixture.ts',
        '**/*.fixture.tsx',
        '**/*.css',
        // Generated shadcn-style UI primitives are not hand-maintained.
        'src/components/ui/**',
        // ai-elements is a vendored UI kit. Its self-made input/output components
        // are now linted (see .oxlintrc.json per #657); per-file coverage is deferred
        // to a follow-up because raising the large kit to 100% is a separate effort.
        // Vendored display-only (storybook demo) components live under vendor/.
        'src/components/ai-elements/**',
        // 'src/components/storybook/**' was removed in Issue #1207: the
        // directory no longer exists, so the pattern excluded nothing.
        // Self-made theme primitives were previously excluded by the src/components/**
        // blanket; kept out of coverage until they get dedicated tests.
        'src/components/ModeToggle.tsx',
        'src/components/ThemeProvider.tsx',
        // Two of the three patterns previously written without the src/
        // prefix (options/main.tsx, lib/storybook) stay excluded with an
        // audited rationale in ci-contract/coverage-policy.ts. The third,
        // src/constants/defaultColors.ts, returned to the denominator in
        // Issue #1212: it contains logic and already has a dedicated test,
        // so excluding it was not justified.
        'src/entrypoints/options/main.tsx',
        'src/lib/storybook/**',
      ],
    },
    pool: 'threads',
    isolate: true,
    testTimeout: 15000,
    projects: [
      {
        resolve: {
          alias,
        },
        test: {
          name: 'dom',
          environment: 'happy-dom',
          setupFiles: sharedSetupFiles,
          exclude: [...sharedExclude, '**/*.node.test.tsx'],
          include: ['**/*.test.tsx', '**/*.dom.test.ts', ...legacyDomTests],
        },
      },
      {
        resolve: {
          alias,
        },
        test: {
          name: 'node',
          environment: 'node',
          setupFiles: sharedSetupFiles,
          exclude: [...sharedExclude, '**/*.dom.test.ts', ...legacyDomTests],
          include: ['**/*.test.ts', '**/*.node.test.tsx'],
        },
      },
    ],
  },
})
