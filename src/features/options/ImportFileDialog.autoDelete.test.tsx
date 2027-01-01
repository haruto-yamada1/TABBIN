// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BackupMapper, inspectBackupV2 } from '@/contexts/backup/public-api'
import type { BackupDataV2 } from '@/contexts/backup/public-api'
import type { UserSettings } from '@/contexts/settings/public-api'
import { defaultSettings } from '@/lib/storage/settings'

import { ImportFileDialog } from './ImportFileDialog'
import backupFixture from './lib/import-export/v2/fixtures/backup-v2-current.json'

const mocks = vi.hoisted(() => ({
  importBackupV2WithRecovery: vi.fn(),
  readBackupImportCurrent: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn() },
}))

vi.mock('sonner', () => ({ toast: mocks.toast }))
vi.mock('@/app/composition/optionsBackupRecovery', () => ({
  importBackupV2WithRecovery: mocks.importBackupV2WithRecovery,
  readBackupImportCurrent: mocks.readBackupImportCurrent,
}))
vi.mock('@/features/i18n/context/I18nProvider', async () => {
  const { getMessage } = await import('@/features/i18n/lib/language')
  return {
    useI18n: () => ({
      language: 'ja',
      t: (
        key: string,
        fallback?: string,
        values?: Record<string, string>,
      ): string => getMessage('ja', key, fallback, values),
    }),
  }
})

const SAVED_AT = Date.UTC(2020, 0, 1)

const createData = (
  autoDeletePeriod: NonNullable<UserSettings['autoDeletePeriod']>,
  urlCount: number,
): BackupDataV2 =>
  BackupMapper.toBackupData(
    {
      analyticsViews: [],
      conversations: [],
      messages: [],
      revision: 0,
      savedTabs: {
        categories: [],
        collections: [
          {
            createdAt: SAVED_AT,
            definition: { domain: 'https://example.com', type: 'domain' },
            id: 'domain',
            name: 'https://example.com',
            sortOrder: 1024,
            updatedAt: SAVED_AT,
          },
        ],
        groups: [],
        memberships: Array.from({ length: urlCount }, (_, index) => ({
          addedAt: SAVED_AT,
          collectionId: 'domain',
          sortOrder: (index + 1) * 1024,
          updatedAt: SAVED_AT,
          urlId: `url-${index}`,
        })),
        urls: Array.from({ length: urlCount }, (_, index) => ({
          firstSavedAt: SAVED_AT,
          id: `url-${index}`,
          lastSavedAt: SAVED_AT,
          normalizedUrl: `https://example.com/${index}`,
          title: `URL ${index}`,
          updatedAt: SAVED_AT,
          url: `https://example.com/${index}`,
        })),
      },
    },
    { ...defaultSettings, autoDeletePeriod },
  )

const selectFile = (incoming: BackupDataV2) => {
  const backup = { ...backupFixture, data: incoming }
  expect(inspectBackupV2(backup).data).toStrictEqual(incoming)
  // eslint-disable-next-line testing-library/prefer-user-event -- the file input is hidden
  fireEvent.change(screen.getByTestId('hidden-file-input'), {
    target: {
      files: [
        new File([JSON.stringify(backup)], 'backup.json', {
          type: 'application/json',
        }),
      ],
    },
  })
}

const openPreview = async (incoming: BackupDataV2) => {
  render(<ImportFileDialog onImportSuccess={async () => undefined} />)
  selectFile(incoming)
  await screen.findByRole('checkbox', { name: '保存タブ' })
}

const pauseCheckbox = () =>
  screen.queryByRole<HTMLInputElement>('checkbox', {
    name: '自動削除を止めて取り込む',
  })

describe('取り込み前の自動削除の確認 (#1311)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal(
      'ResizeObserver',
      class {
        disconnect() {}
        observe() {}
        unobserve() {}
      },
    )
    mocks.readBackupImportCurrent.mockResolvedValue({
      data: createData('30days', 0),
      revision: 1,
    })
    mocks.importBackupV2WithRecovery.mockResolvedValue({
      autoDeletePaused: true,
    })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('件数を示し、そのまま進めると直後の自動削除を許可しない', async () => {
    const user = userEvent.setup()
    await openPreview(createData('30days', 3))

    expect(
      screen.getByText(
        '取り込むと、3件の URL がすぐに自動削除の対象になります',
      ),
    ).toBeTruthy()
    expect(pauseCheckbox()?.checked).toBe(true)
    await user.click(screen.getByRole('button', { name: /^インポート/u }))

    await vi.waitFor(() => {
      expect(mocks.toast.success).toHaveBeenCalledWith(
        expect.stringContaining('自動削除を止めました'),
      )
    })
    expect(
      mocks.importBackupV2WithRecovery.mock.calls[0]?.[1],
    ).not.toHaveProperty('allowImmediateExpiry')
  })

  it('利用者がチェックを外したときだけ、直後の自動削除を許可する', async () => {
    const user = userEvent.setup()
    await openPreview(createData('30days', 3))
    const checkbox = pauseCheckbox()
    if (!checkbox) {
      throw new Error('The auto delete choice should be visible.')
    }

    await user.click(checkbox)
    expect(
      screen.getByText(/復元できるのは30日間、最大2,000件です/u),
    ).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /^インポート/u }))

    await vi.waitFor(() => {
      expect(mocks.importBackupV2WithRecovery).toHaveBeenCalledOnce()
    })
    expect(mocks.importBackupV2WithRecovery.mock.calls[0]?.[1]).toMatchObject({
      allowImmediateExpiry: true,
    })
  })

  it('選んだデータに合わせて件数を更新し、対象がなければ表示しない', async () => {
    const user = userEvent.setup()
    await openPreview(createData('never', 3))
    expect(pauseCheckbox()).toBeNull()

    // 設定を取り込まないと、現在の30日の設定が URL に適用される。
    await user.click(screen.getByRole('checkbox', { name: '設定' }))
    expect(pauseCheckbox()).not.toBeNull()

    await user.click(screen.getByRole('checkbox', { name: '保存タブ' }))
    expect(pauseCheckbox()).toBeNull()
  })

  it('別のファイルを選び直すと、選択を既定に戻す', async () => {
    const user = userEvent.setup()
    await openPreview(createData('30days', 3))
    const checkbox = pauseCheckbox()
    if (!checkbox) {
      throw new Error('The auto delete choice should be visible.')
    }
    await user.click(checkbox)
    expect(pauseCheckbox()?.checked).toBe(false)

    // 同じ画面のまま選び直す。作り直すと、選択が残る不具合を見逃す。
    selectFile(createData('30days', 2))
    await screen.findByText(
      '取り込むと、2件の URL がすぐに自動削除の対象になります',
    )
    expect(pauseCheckbox()?.checked).toBe(true)
  })
})
