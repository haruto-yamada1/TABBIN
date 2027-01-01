// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { inspectBackupV2 } from '@/contexts/backup/public-api'

import { ImportExportSettings } from './ImportExportSettings'
import backupFixture from './lib/import-export/v2/fixtures/backup-v2-current.json'

const current = { data: inspectBackupV2(backupFixture).data, revision: 1 }
const comparison = {
  changes: [],
  checkedAt: 0,
  current,
  incoming: current.data,
}

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('@/features/options/lib/import-export', () => ({
  downloadAsJson: vi.fn(),
  importSettings: vi.fn(),
  prepareImportPreview: vi.fn(),
}))

vi.mock('@/app/composition/optionsBackupV2Export', () => ({
  exportBackupV2: vi.fn(),
}))

vi.mock('@/app/composition/optionsBackupRecovery', () => ({
  listBackupRecoverySnapshots: vi.fn(),
  restoreBackupRecoverySnapshot: vi.fn(),
}))

vi.mock('@/lib/browser/runtime', () => ({
  sendRuntimeMessage: vi.fn(),
}))

vi.mock('@/features/i18n/context/I18nProvider', () => ({
  useI18n: () => ({
    language: 'en',
    t: (key: string, fallback?: string, values?: Record<string, string>) => {
      const messages: Record<string, string> = {
        'options.importExport.cancel': 'Cancel',
        'options.importExport.dialogDescription':
          'Restore settings and tab data from a backup file exported earlier.',
        'options.importExport.dialogTitle': 'Import settings and tab data',
        'options.importExport.dropActive': 'Drop the file here',
        'options.importExport.dropIdle': 'Drag and drop a JSON file',
        'options.importExport.scopeDescription':
          'Backups include saved URLs, categories, custom projects, analytics data, AI chat history, and AI settings.',
        'options.importExport.scopeTitle': 'Backup scope',
        'options.importExport.export': 'Export settings and tab data',
        'options.importExport.exporting': 'Exporting...',
        'options.importExport.exportError': 'An error occurred while exporting',
        'options.importExport.exportSuccess': 'Exported settings and tab data',
        'options.importExport.import': 'Import settings and tab data',
        'options.importExport.importError':
          'Failed to import settings and tab data',
        'options.importExport.importFormatError':
          'The imported data format is invalid',
        'options.importExport.importing': 'Importing...',
        'options.importExport.invalidJson': 'Please select a JSON file',
        'options.importExport.replaceDescription':
          'Warning: all existing data will be replaced.',
        'options.importExport.replaceLabel': 'Warning',
        'options.importExport.replaceWarning':
          'Importing will overwrite all current settings and tab data. This cannot be undone.',
        'options.importExport.replaceSuccess':
          'Replaced settings and tab data (version: {{version}}, created: {{timestamp}}){{unresolved}}',
        'options.importExport.readError': 'Failed to read the file',
        'options.importExport.selectFile': 'Click to choose a file',
        'options.importExport.unresolvedWarning':
          ' ({{count}} unresolved, {{placeholderCount}} placeholders)',
        'options.importExport.previewTitle': 'Import Preview',
        'options.importExport.previewDescription':
          'Review the data before importing.',
        'options.importExport.previewVersion': 'Backup Version: {{version}}',
        'options.importExport.previewTimestamp': 'Backup Date: {{timestamp}}',
        'options.importExport.previewCategories': 'Categories: {{count}}',
        'options.importExport.previewDomains': 'Domains: {{count}}',
        'options.importExport.previewProjects': 'Projects: {{count}}',
        'options.importExport.previewAiChat': 'AI Chat History: {{hasAiChat}}',
        'options.importExport.unsupportedLegacyBackup':
          'This backup format is not supported.',
        'options.importExport.autoBackup':
          'Create a recovery backup before importing',
        'options.importExport.autoBackupDescription':
          'Saves current settings to allow recovery if the import fails or is accidental.',
        'options.importExport.recoveryDescription':
          'Created {{createdAt}}. Available until {{expiresAt}}.',
        'options.importExport.recoveryRestore': 'Restore original data',
        'options.importExport.recoveryRestoreConfirmAction': 'Restore now',
        'options.importExport.recoveryRestoreConfirmDescription':
          'Replace current data with this recovery point?',
        'options.importExport.recoveryRestoreConfirmTitle':
          'Restore the data from before import?',
        'options.importExport.recoveryRestoreError':
          'Could not restore the original data',
        'options.importExport.recoveryRestoreSuccess':
          'Restored the original data',
        'options.importExport.recoveryRestoring': 'Restoring...',
        'options.importExport.recoveryTitle': 'Recovery point available',
        'options.importExport.back': 'Back',
        'options.importExport.confirmImport': 'Confirm Import',
        'common.yes': 'Yes',
        'common.no': 'No',
      }

      const template = messages[key] ?? fallback ?? key

      return template.replaceAll(
        /\{\{(\w+)\}\}/g,
        (_: string, token: string) => values?.[token] ?? '',
      )
    },
  }),
}))

import { toast } from 'sonner'

import {
  listBackupRecoverySnapshots,
  restoreBackupRecoverySnapshot,
} from '@/app/composition/optionsBackupRecovery'
import { exportBackupV2 } from '@/app/composition/optionsBackupV2Export'
import type { PersistenceRecoverySnapshotSummary } from '@/contexts/saved-tabs/public-api'
import {
  downloadAsJson,
  prepareImportPreview,
  importSettings,
} from '@/features/options/lib/import-export'
import { sendRuntimeMessage } from '@/lib/browser/runtime'
import { BACKUP_RESOURCE_LIMITS } from '@/lib/persistence/backupResourcePolicy'

type ReaderMode = 'success' | 'empty' | 'error'

let readerMode: ReaderMode = 'success'
let readerContent = '{"import":"payload"}'
let readerAsync = false

class MockFileReader {
  onload: ((event: ProgressEvent<FileReader>) => void) | null = null
  onerror: ((event: ProgressEvent<FileReader>) => void) | null = null

  readAsText(_file: Blob) {
    const dispatch = (fn: () => void) => {
      if (readerAsync) {
        setTimeout(fn, 0)
        return
      }
      fn()
    }

    if (readerMode === 'error') {
      dispatch(() => {
        this.onerror?.(new ProgressEvent('error') as ProgressEvent<FileReader>)
      })
      return
    }

    const result = readerMode === 'empty' ? '' : readerContent
    dispatch(() => {
      this.onload?.({
        target: { result },
      } as unknown as ProgressEvent<FileReader>)
    })
  }
}

const getHiddenFileInput = (container: HTMLElement): HTMLInputElement =>
  within(container).getByTestId('hidden-file-input') as HTMLInputElement

const getDropzoneFileInput = (): HTMLInputElement =>
  screen.getByTestId('dropzone-file-input') as HTMLInputElement

const recoverySnapshot = {
  createdAt: Date.UTC(2026, 6, 29, 12),
  expiresAt: Date.UTC(2026, 7, 5, 12),
  id: '00000000-0000-4000-8000-000000000740',
  serializedBytes: 1_024,
  sourceRevision: 1,
} as const satisfies PersistenceRecoverySnapshotSummary

describe('ImportExportSettingsコンポーネント', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(downloadAsJson).mockResolvedValue(undefined)
    vi.mocked(prepareImportPreview).mockResolvedValue({
      success: true,
      message: 'ok',
      preview: {
        comparison,
        version: '1.0.0',
        timestamp: '2026-02-16T00:00:00.000Z',
        categoriesCount: 1,
        domainsCount: 1,
        projectsCount: 0,
        hasAiChat: false,
        hasAnalytics: false,
      },
    })
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    vi.spyOn(console, 'error').mockImplementation(() => {})
    readerMode = 'success'
    readerContent = '{"import":"payload"}'
    readerAsync = false
    vi.mocked(listBackupRecoverySnapshots).mockResolvedValue([])
    vi.mocked(restoreBackupRecoverySnapshot).mockResolvedValue({
      notification: {
        event: {
          changeId: 'recovery-change',
          revision: 3,
          scopes: ['recoverySnapshots'],
        },
        kind: 'committed_and_published',
      },
      revision: 3,
    })
    vi.mocked(sendRuntimeMessage).mockResolvedValue(undefined)

    ;(globalThis as Record<string, unknown>).FileReader =
      MockFileReader as unknown as typeof FileReader

    vi.mocked(exportBackupV2).mockResolvedValue({
      collections: [],
      envelope: {
        appVersion: '2.0.20',
        data: {
          analyticsViews: [],
          conversations: [],
          messages: [],
          savedTabs: {
            categories: [],
            collections: [],
            groups: [],
            memberships: [],
            urls: [],
          },
          userSettings: {
            clickBehavior: 'saveWindowTabs',
            confirmDeleteAll: false,
            confirmDeleteEach: false,
            enableCategories: true,
            excludePatterns: [],
            excludePinnedTabs: true,
            openAllInNewWindow: false,
            openUrlInBackground: true,
            removeTabAfterExternalDrop: true,
            focusExistingOpenTab: false,
            protectFavoriteFromAutoRemoval: true,
            removeTabAfterOpen: true,
            showRelativeSavedTime: false,
            showSavedTime: false,
          },
        },
        exportedAt: '2026-02-16T00:00:00.000Z',
        schemaVersion: 2,
      },
      omissions: [],
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('全項目が選択されたプレビューで対象を絞ってからバックアップをダウンロードする', async () => {
    const user = userEvent.setup()
    render(<ImportExportSettings />)

    await user.click(
      screen.getByRole('button', { name: 'Export settings and tab data' }),
    )

    await waitFor(() => {
      expect(exportBackupV2).toHaveBeenCalledTimes(1)
    })

    expect(downloadAsJson).not.toHaveBeenCalled()
    const dialog = await screen.findByRole('dialog')
    const confirm = within(dialog).getByRole('button', {
      name: 'options.importExport.confirmExport',
    })
    expect(confirm).toBeEnabled()
    const uncheckSection = async (section: string) => {
      const checkbox = within(dialog).getByRole('checkbox', {
        name: `options.importExport.section.${section}`,
      })
      expect(checkbox).toBeChecked()
      await user.click(checkbox)
    }
    await uncheckSection('savedTabs')
    await uncheckSection('userSettings')
    await uncheckSection('aiChat')
    await uncheckSection('analyticsViews')
    expect(confirm).toBeDisabled()
    await user.click(
      within(dialog).getByRole('checkbox', {
        name: 'options.importExport.section.savedTabs',
      }),
    )
    await user.click(confirm)

    expect(downloadAsJson).toHaveBeenCalledTimes(1)
    expect(vi.mocked(downloadAsJson).mock.calls[0]?.[1]).toMatch(
      /^tab-manager-backup-\d{4}-\d{2}-\d{2}\.json$/,
    )
    expect(toast.success).toHaveBeenCalledWith('Exported settings and tab data')
  })

  it('バックアップに含まれるデータ範囲を表示する', () => {
    render(<ImportExportSettings />)

    expect(screen.getByText('Backup scope')).toBeTruthy()
    expect(
      screen.getByText(
        'Backups include saved URLs, categories, custom projects, analytics data, AI chat history, and AI settings.',
      ),
    ).toBeTruthy()
  })

  it('保存済み回復ポイントを表示し確認後に元のデータへ戻す', async () => {
    const user = userEvent.setup()
    vi.mocked(listBackupRecoverySnapshots).mockResolvedValue([recoverySnapshot])

    render(<ImportExportSettings />)

    expect(await screen.findByText('Recovery point available')).toBeTruthy()
    await user.click(
      screen.getByRole('button', { name: 'Restore original data' }),
    )
    expect(
      screen.getByText('Restore the data from before import?'),
    ).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Restore now' }))

    await waitFor(() => {
      expect(restoreBackupRecoverySnapshot).toHaveBeenCalledWith(
        '00000000-0000-4000-8000-000000000740',
      )
      expect(sendRuntimeMessage).toHaveBeenCalledWith({
        action: 'settingsImported',
      })
      expect(toast.success).toHaveBeenCalledWith('Restored the original data')
    })
  })

  it('復元後の通知失敗を復元失敗として表示しない', async () => {
    const user = userEvent.setup()
    const secret = 'https://secret.example.test/private'
    vi.mocked(listBackupRecoverySnapshots).mockResolvedValue([recoverySnapshot])
    vi.mocked(sendRuntimeMessage).mockRejectedValue(new Error(secret))

    render(<ImportExportSettings />)
    await screen.findByText('Recovery point available')
    await user.click(
      screen.getByRole('button', { name: 'Restore original data' }),
    )
    await user.click(screen.getByRole('button', { name: 'Restore now' }))

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith('Restored the original data')
    })
    expect(toast.error).not.toHaveBeenCalledWith(
      'Could not restore the original data',
    )
    expect(restoreBackupRecoverySnapshot).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      secret,
    )
  })

  it('復元失敗時は内容をログへ出さず失敗を通知する', async () => {
    const user = userEvent.setup()
    const secret = 'https://secret.example.test/private'
    vi.mocked(listBackupRecoverySnapshots).mockResolvedValue([recoverySnapshot])
    vi.mocked(restoreBackupRecoverySnapshot).mockRejectedValue(
      new Error(secret),
    )

    render(<ImportExportSettings />)
    await screen.findByText('Recovery point available')
    await user.click(
      screen.getByRole('button', { name: 'Restore original data' }),
    )
    await user.click(screen.getByRole('button', { name: 'Restore now' }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        'Could not restore the original data',
      )
    })
    expect(sendRuntimeMessage).not.toHaveBeenCalled()
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      secret,
    )
  })

  it('古い一覧取得結果でインポート後の回復ポイントを上書きしない', async () => {
    const user = userEvent.setup()
    let resolveInitialRequest:
      | ((snapshots: readonly PersistenceRecoverySnapshotSummary[]) => void)
      | undefined
    const initialRequest = new Promise<
      readonly PersistenceRecoverySnapshotSummary[]
    >((resolve) => {
      resolveInitialRequest = resolve
    })
    vi.mocked(listBackupRecoverySnapshots)
      .mockImplementationOnce(async () => initialRequest)
      .mockResolvedValueOnce([recoverySnapshot])
    vi.mocked(importSettings).mockResolvedValue({
      success: true,
      message: 'Import successful',
    })

    const { container } = render(<ImportExportSettings />)
    // user.upload internally calls user.click which fails on hidden inputs.
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })
    await user.click(
      await screen.findByRole('button', { name: 'Confirm Import' }),
    )

    expect(await screen.findByText('Recovery point available')).toBeTruthy()
    await act(async () => {
      resolveInitialRequest?.([])
      await initialRequest
    })
    expect(screen.getByText('Recovery point available')).toBeTruthy()
  })

  it('エクスポート失敗時にエラートーストを表示する', async () => {
    const user = userEvent.setup()
    const secret = 'https://secret.example.test/private'
    vi.mocked(exportBackupV2).mockRejectedValue(new Error(secret))

    render(<ImportExportSettings />)

    await user.click(
      screen.getByRole('button', { name: 'Export settings and tab data' }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        'An error occurred while exporting',
      )
    })
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      secret,
    )
  })

  it('import UIはcurrent Backup V2のoverwriteだけを案内する', async () => {
    const user = userEvent.setup()
    vi.mocked(importSettings).mockResolvedValue({
      success: true,
      message: 'ok',
    })

    const { container } = render(<ImportExportSettings />)

    await user.click(
      screen.getByRole('button', { name: 'Import settings and tab data' }),
    )

    expect(
      screen.getByText('Warning: all existing data will be replaced.'),
    ).toBeTruthy()
    expect(screen.queryByRole('checkbox')).toBeNull()

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Confirm Import' }),
      ).toBeTruthy()
    })

    await user.click(screen.getByRole('button', { name: 'Confirm Import' }))

    await waitFor(() => {
      expect(importSettings).toHaveBeenCalledWith(
        readerContent,
        expect.any(Function),
        {
          current,
          selection: {
            savedTabs: true,
            userSettings: true,
            aiChat: true,
            analyticsViews: true,
          },
        },
      )
    })
  })

  it('current Backup V2をoverwrite modeでインポートする', async () => {
    const user = userEvent.setup()
    vi.mocked(prepareImportPreview).mockResolvedValueOnce({
      success: true,
      message: 'ok',
      preview: {
        comparison,
        categoriesCount: 0,
        domainsCount: 0,
        hasAiChat: false,
        hasAnalytics: false,
        projectsCount: 0,
        timestamp: '2026-08-12T00:00:00.000Z',
        version: '2.0.20',
      },
    })
    vi.mocked(importSettings).mockResolvedValue({
      success: true,
      message: 'ok',
    })
    const { container } = render(<ImportExportSettings />)

    await user.click(
      screen.getByRole('button', { name: 'Import settings and tab data' }),
    )
    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })
    await user.click(
      await screen.findByRole('button', { name: 'Confirm Import' }),
    )

    await waitFor(() => {
      expect(importSettings).toHaveBeenCalledWith(
        readerContent,
        expect.any(Function),
        {
          current,
          selection: {
            savedTabs: true,
            userSettings: true,
            aiChat: true,
            analyticsViews: true,
          },
        },
      )
    })
  })

  it('ファイル未選択時は file change イベントを無視する', async () => {
    const { container } = render(<ImportExportSettings />)

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: { files: [] },
    })

    await waitFor(() => {
      expect(importSettings).not.toHaveBeenCalled()
    })
  })

  it('dropzone input 経由（onDrop 経路）で非同期読み取りを完了してからインポートする', async () => {
    readerAsync = true
    const user = userEvent.setup()
    vi.mocked(importSettings).mockResolvedValue({
      success: true,
      message: 'ok',
    })

    render(<ImportExportSettings />)

    await user.click(
      screen.getByRole('button', { name: 'Import settings and tab data' }),
    )

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(getDropzoneFileInput(), {
      target: {
        files: [
          new File(['dummy'], 'dropzone.json', { type: 'application/json' }),
        ],
      },
    })

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Confirm Import' }),
      ).toBeTruthy()
    })

    await user.click(screen.getByRole('button', { name: 'Confirm Import' }))

    await waitFor(() => {
      expect(importSettings).toHaveBeenCalledWith(
        readerContent,
        expect.any(Function),
        {
          current,
          selection: {
            savedTabs: true,
            userSettings: true,
            aiChat: true,
            analyticsViews: true,
          },
        },
      )
    })
  })

  it('複数の JSON ファイルをドロップした場合はどのファイルも読み込まない', async () => {
    const user = userEvent.setup()
    using readSpy = vi.spyOn(MockFileReader.prototype, 'readAsText')
    render(<ImportExportSettings />)

    await user.click(
      screen.getByRole('button', { name: 'Import settings and tab data' }),
    )

    const files = [
      new File(['first'], 'first.json', { type: 'application/json' }),
      new File(['second'], 'second.json', { type: 'application/json' }),
    ]
    await act(async () => {
      fireEvent.drop(screen.getByTestId('import-dropzone'), {
        dataTransfer: {
          files,
          items: files.map((file) => ({
            kind: 'file',
            type: file.type,
            getAsFile: () => file,
          })),
          types: ['Files'],
        },
      })
    })

    expect(readSpy).not.toHaveBeenCalled()
    expect(prepareImportPreview).not.toHaveBeenCalled()
    expect(importSettings).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Confirm Import' })).toBeNull()
    expect(screen.getByText('Drag and drop a JSON file')).toBeTruthy()
  })

  it('dropzone 上でドラッグ中にドラッグアクティブラベルを表示する', async () => {
    const user = userEvent.setup()
    render(<ImportExportSettings />)

    await user.click(
      screen.getByRole('button', { name: 'Import settings and tab data' }),
    )

    const dropzone = screen.getByTestId('import-dropzone')

    fireEvent.dragEnter(dropzone, {
      dataTransfer: {
        files: [new File(['x'], 'drag.json', { type: 'application/json' })],
        items: [],
        types: ['Files'],
      },
    })

    await waitFor(() => {
      expect(screen.getByText('Drop the file here')).toBeTruthy()
    })
  })

  it('受け入れファイルがない drop イベントは処理しない', async () => {
    const user = userEvent.setup()
    render(<ImportExportSettings />)

    await user.click(
      screen.getByRole('button', { name: 'Import settings and tab data' }),
    )

    const dropzone = screen.getByTestId('import-dropzone')

    fireEvent.drop(dropzone, {
      dataTransfer: {
        files: [],
        items: [],
        types: ['Files'],
      },
    })

    await waitFor(() => {
      expect(importSettings).not.toHaveBeenCalled()
    })
  })

  it('戻るボタンをクリックすると選択ステップに戻る', async () => {
    const user = userEvent.setup()
    const { container } = render(<ImportExportSettings />)

    await user.click(
      screen.getByRole('button', { name: 'Import settings and tab data' }),
    )

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Confirm Import' }),
      ).toBeTruthy()
    })

    await user.click(screen.getByRole('button', { name: 'Back' }))

    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Confirm Import' }),
      ).toBeNull()
    })
    expect(screen.getByText('Drag and drop a JSON file')).toBeTruthy()
  })

  it('読み込み前に JSON 以外のファイルを拒否する', async () => {
    const { container } = render(<ImportExportSettings />)

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [new File(['dummy'], 'backup.txt', { type: 'text/plain' })],
      },
    })

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Please select a JSON file')
    })
    expect(importSettings).not.toHaveBeenCalled()
  })

  it('旧10MiB上限を超えても共有Backup上限内なら読み込む', async () => {
    const { container } = render(<ImportExportSettings />)
    const file = new File(['dummy'], 'supported.json', {
      type: 'application/json',
    })
    Object.defineProperty(file, 'size', { value: 10 * 1024 * 1024 + 1 })
    const readAsText = vi.spyOn(MockFileReader.prototype, 'readAsText')

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: { files: [file] },
    })

    await waitFor(() => {
      expect(readAsText).toHaveBeenCalledWith(file)
      expect(prepareImportPreview).toHaveBeenCalledWith(
        readerContent,
        expect.any(Function),
      )
    })
    expect(toast.error).not.toHaveBeenCalledWith(
      'options.importExport.fileTooLarge',
    )
  })

  it('共有Backup上限を超えるJSONは読み込み前に拒否する', async () => {
    const { container } = render(<ImportExportSettings />)
    const file = new File(['dummy'], 'too-large.json', {
      type: 'application/json',
    })
    Object.defineProperty(file, 'size', {
      value: BACKUP_RESOURCE_LIMITS.maxSerializedBytes + 1,
    })
    const readAsText = vi.spyOn(MockFileReader.prototype, 'readAsText')

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: { files: [file] },
    })

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        'options.importExport.fileTooLarge',
      )
    })
    expect(readAsText).not.toHaveBeenCalled()
  })

  it('プレビュー解析が失敗した場合はプレビューの失敗メッセージを表示する', async () => {
    vi.mocked(prepareImportPreview).mockResolvedValueOnce({
      diagnostic: {
        errorCode: 'INVALID_BACKUP',
        issueCodes: [],
        stage: 'format-detection',
      },
      success: false,
      message: 'Preview failed',
    })

    const { container } = render(<ImportExportSettings />)

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Preview failed')
    })
    expect(screen.queryByRole('button', { name: 'Confirm Import' })).toBeNull()
  })

  it('プレビュー解析が例外を投げた場合は読み込みエラーを表示する', async () => {
    vi.mocked(prepareImportPreview).mockImplementationOnce(() => {
      throw new Error('preview crashed')
    })

    const { container } = render(<ImportExportSettings />)

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to read the file')
    })
    expect(console.error).toHaveBeenCalledWith('プレビューエラー')
  })

  it('プレビューで AI chat を含むバックアップは Yes と表示する', async () => {
    vi.mocked(prepareImportPreview).mockResolvedValueOnce({
      success: true,
      message: 'ok',
      preview: {
        comparison,
        categoriesCount: 1,
        domainsCount: 1,
        hasAiChat: true,
        hasAnalytics: true,
        projectsCount: 1,
        timestamp: '2026-02-16T00:00:00.000Z',
        version: '1.0.0',
      },
    })

    const { container } = render(<ImportExportSettings />)

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })

    await waitFor(() => {
      expect(screen.getByText('Yes')).toBeTruthy()
    })
    expect(screen.queryByText('Legacy backup')).toBeNull()
  })

  it('legacy backupをimport可能なpreviewとして表示しない', async () => {
    vi.mocked(prepareImportPreview).mockResolvedValueOnce({
      diagnostic: {
        errorCode: 'UNSUPPORTED_LEGACY_BACKUP',
        issueCodes: [],
        stage: 'format-detection',
      },
      message: 'This backup format is not supported.',
      success: false,
    })

    const { container } = render(<ImportExportSettings />)

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'legacy-backup.json', {
            type: 'application/json',
          }),
        ],
      },
    })

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        'This backup format is not supported.',
      )
    })
    expect(screen.queryByRole('button', { name: 'Confirm Import' })).toBeNull()
  })

  it('JSON ファイルを正常にインポートして background に通知する', async () => {
    const user = userEvent.setup()
    vi.mocked(importSettings).mockResolvedValue({
      success: true,
      message: 'Import successful',
    })

    const { container } = render(<ImportExportSettings />)

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Confirm Import' }),
      ).toBeTruthy()
    })

    await user.click(screen.getByRole('button', { name: 'Confirm Import' }))

    await waitFor(() => {
      expect(importSettings).toHaveBeenCalledWith(
        readerContent,
        expect.any(Function),
        {
          current,
          selection: {
            savedTabs: true,
            userSettings: true,
            aiChat: true,
            analyticsViews: true,
          },
        },
      )
    })

    expect(toast.success).toHaveBeenCalledWith('Import successful')
    expect(sendRuntimeMessage).toHaveBeenCalledWith({
      action: 'settingsImported',
    })
  })

  it('インポート結果が失敗時は importSettings の失敗メッセージを表示する', async () => {
    const user = userEvent.setup()
    vi.mocked(importSettings).mockResolvedValue({
      diagnostic: {
        errorCode: 'INVALID_BACKUP',
        issueCodes: [],
        stage: 'format-detection',
      },
      success: false,
      message: 'Validation error',
    })

    const { container } = render(<ImportExportSettings />)

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Confirm Import' }),
      ).toBeTruthy()
    })

    await user.click(screen.getByRole('button', { name: 'Confirm Import' }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Validation error')
    })

    expect(sendRuntimeMessage).not.toHaveBeenCalled()
  })

  it('インポートで例外発生時に汎用エラーを表示する', async () => {
    const user = userEvent.setup()
    vi.mocked(importSettings).mockRejectedValue(new Error('import failed'))

    const { container } = render(<ImportExportSettings />)

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Confirm Import' }),
      ).toBeTruthy()
    })

    await user.click(screen.getByRole('button', { name: 'Confirm Import' }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        'Failed to import settings and tab data',
      )
    })
  })

  it('passes the selected sections and disables confirmation when all are unchecked', async () => {
    const user = userEvent.setup()
    vi.mocked(importSettings).mockResolvedValue({
      success: true,
      message: 'ok',
    })
    const { container } = render(<ImportExportSettings />)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })
    await screen.findByRole('button', { name: 'Confirm Import' })
    const boxes = screen.getAllByRole('checkbox')
    await user.click(boxes[0] as HTMLElement)
    await user.click(boxes[1] as HTMLElement)
    await user.click(boxes[2] as HTMLElement)
    await user.click(boxes[3] as HTMLElement)
    expect(
      screen
        .getByRole('button', { name: 'Confirm Import' })
        .hasAttribute('disabled'),
    ).toBe(true)
    await user.click(
      screen.getByRole('checkbox', {
        name: 'options.importExport.section.savedTabs',
      }),
    )
    await user.click(screen.getByRole('button', { name: 'Confirm Import' }))
    expect(importSettings).toHaveBeenCalledWith(
      readerContent,
      expect.any(Function),
      {
        current,
        selection: {
          savedTabs: true,
          userSettings: false,
          aiChat: false,
          analyticsViews: false,
        },
      },
    )
  })

  it('shows a bounded change list and lets the user inspect the next page', async () => {
    const user = userEvent.setup()
    vi.mocked(prepareImportPreview).mockResolvedValueOnce({
      success: true,
      message: 'ok',
      preview: {
        version: '2',
        timestamp: '2026-01-01T00:00:00.000Z',
        categoriesCount: 0,
        domainsCount: 0,
        projectsCount: 0,
        hasAiChat: false,
        hasAnalytics: false,
        comparison: {
          ...comparison,
          changes: Array.from({ length: 21 }, (_, i) => ({
            section: 'savedTabs',
            entity: 'urls',
            id: String(i),
            kind: 'added',
            before: '',
            after: `URL row ${i}`,
          })),
        },
      },
    })
    const { container } = render(<ImportExportSettings />)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })
    const list = await screen.findByRole('list', {
      name: 'options.importExport.diffTitle',
    })
    expect(within(list).getAllByRole('listitem')).toHaveLength(20)
    expect(screen.queryByText('URL row 20')).toBeNull()
    await user.click(
      screen.getByRole('button', { name: 'options.importExport.nextPage' }),
    )
    expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByText('URL row 20')).toBeTruthy()
    await user.click(
      screen.getByRole('button', { name: 'options.importExport.previousPage' }),
    )
    expect(screen.getByText('URL row 0')).toBeTruthy()
  })

  it('ignores a late preview result after closing the dialog', async () => {
    const user = userEvent.setup()
    let finish: (
      result: Awaited<ReturnType<typeof prepareImportPreview>>,
    ) => void = () => {}
    vi.mocked(prepareImportPreview).mockImplementationOnce(
      async () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    const { container } = render(<ImportExportSettings />)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })
    await user.keyboard('{Escape}')
    await act(async () => {
      finish({
        success: true,
        message: 'ok',
        preview: {
          comparison,
          version: 'late',
          timestamp: '2026-01-01T00:00:00.000Z',
          categoriesCount: 0,
          domainsCount: 0,
          projectsCount: 0,
          hasAiChat: false,
          hasAnalytics: false,
        },
      })
    })
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(
      screen.getByRole('button', { name: 'Import settings and tab data' }),
    )
    expect(screen.queryByRole('button', { name: 'Confirm Import' })).toBeNull()
    expect(importSettings).not.toHaveBeenCalled()
  })

  it('confirms exactly the reviewed file without reading it again', async () => {
    const user = userEvent.setup()
    vi.mocked(importSettings).mockResolvedValue({
      success: true,
      message: 'ok',
    })
    const readSpy = vi.spyOn(MockFileReader.prototype, 'readAsText')
    const { container } = render(<ImportExportSettings />)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })
    await screen.findByRole('button', { name: 'Confirm Import' })
    const reviewedContent = readerContent
    readerContent = 'different unreviewed payload'
    readerMode = 'error'
    await user.click(screen.getByRole('button', { name: 'Confirm Import' }))
    expect(readSpy).toHaveBeenCalledTimes(1)
    expect(importSettings).toHaveBeenCalledWith(
      reviewedContent,
      expect.any(Function),
      {
        current,
        selection: {
          savedTabs: true,
          userSettings: true,
          aiChat: true,
          analyticsViews: true,
        },
      },
    )
  })

  it('ファイル内容が空のとき読み込みエラーを表示する', async () => {
    readerMode = 'empty'

    const { container } = render(<ImportExportSettings />)

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to read the file')
    })
    expect(importSettings).not.toHaveBeenCalled()
  })

  it('FileReader.onerror 発火時に読み込みエラーを表示する', async () => {
    readerMode = 'error'

    const { container } = render(<ImportExportSettings />)

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to read the file')
    })
    expect(importSettings).not.toHaveBeenCalled()
  })

  it('アンマウント後の非同期 onload を null の file input ref に触れず処理する', async () => {
    const user = userEvent.setup()
    readerMode = 'success'
    readerAsync = true
    vi.mocked(importSettings).mockResolvedValue({
      success: true,
      message: 'ok',
    })

    const { container, unmount } = render(<ImportExportSettings />)

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Confirm Import' }),
      ).toBeTruthy()
    })

    await user.click(screen.getByRole('button', { name: 'Confirm Import' }))

    unmount()

    await new Promise((resolve) => setTimeout(resolve, 0))
    // The component unmounted, so we just ensure it didn't crash.
    // importSettings might have been called or interrupted, but no crash should occur.
  })

  it('アンマウント後の非同期 onerror を null の file input ref に触れず処理する', async () => {
    readerMode = 'error'
    readerAsync = true

    const { container, unmount } = render(<ImportExportSettings />)

    // user.upload internally calls user.click which fails on hidden inputs (pointer-events: none)
    // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
    fireEvent.change(getHiddenFileInput(container), {
      target: {
        files: [
          new File(['dummy'], 'backup.json', { type: 'application/json' }),
        ],
      },
    })

    unmount()

    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(toast.error).not.toHaveBeenCalled()
  })
})
