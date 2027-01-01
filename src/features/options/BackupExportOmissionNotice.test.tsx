// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { exportBackupV2 } from '@/app/composition/optionsBackupV2Export'
import { BackupEnvelopeV2Schema } from '@/contexts/backup/public-api'
import type {
  BackupExportCollection,
  BackupExportOmission,
} from '@/contexts/backup/public-api'
import { getMessages } from '@/features/i18n/messages'
import {
  BACKUP_RESOURCE_LIMITS,
  BackupResourceLimitError,
} from '@/lib/persistence/backupResourcePolicy'

import { ExportBackupDialog } from './ExportBackupDialog'
import backupFixture from './lib/import-export/v2/fixtures/backup-v2-current.json'

vi.mock('@/app/composition/optionsBackupV2Export', () => ({
  exportBackupV2: vi.fn(),
}))
vi.mock('@/features/options/lib/import-export', () => ({
  downloadAsJson: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/features/i18n/context/I18nProvider', () => ({
  useI18n: () => ({
    t: (key: string, fallback?: string, values?: Record<string, string>) => {
      const messages: Readonly<Record<string, string>> = getMessages('ja')
      const template = messages[key] ?? fallback ?? key
      return template.replaceAll(
        /\{\{(\w+)\}\}/g,
        (_: string, token: string) => values?.[token] ?? '',
      )
    },
  }),
}))

import { toast } from 'sonner'

const createOmission = (
  overrides: Partial<BackupExportOmission> = {},
): BackupExportOmission => ({
  collectionIds: [],
  detail: 'https://example.com/?q=aaaa',
  id: 'url-long',
  label: '長い URL のページ',
  reason: 'url',
  section: 'savedTabs',
  ...overrides,
})

const openDialog = async (
  omissions: readonly BackupExportOmission[],
  removedCollections: readonly BackupExportCollection[] = [],
) => {
  const envelope = BackupEnvelopeV2Schema.parse(backupFixture)
  vi.mocked(exportBackupV2).mockResolvedValue({
    collections: [
      ...envelope.data.savedTabs.collections,
      ...removedCollections,
    ],
    envelope,
    omissions,
  })
  const user = userEvent.setup()
  render(<ExportBackupDialog />)
  await user.click(screen.getByRole('button', { name: /エクスポート/ }))
  await screen.findByRole('checkbox', { name: '保存タブ' })
  return user
}

describe('書き出しの確認画面に示す、除いた項目', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })
  afterEach(() => {
    cleanup()
  })

  it('除いた項目の名前・URL・理由を示し、残りは書き出せる', async () => {
    await openDialog([createOmission()])

    expect(
      screen.getByText('上限を超えるため書き出さない項目: 1件'),
    ).toBeVisible()
    const list = screen.getByRole('list', {
      name: 'バックアップから除いた項目',
    })
    expect(list).toHaveTextContent('長い URL のページ')
    expect(list).toHaveTextContent('https://example.com/?q=aaaa')
    expect(list).toHaveTextContent(
      'URL が長すぎるため、タブごと除きます（上限 8 KiB）',
    )
    expect(
      screen.getByRole('button', { name: 'JSON バックアップをダウンロード' }),
    ).toBeEnabled()
  })

  it('除いた項目がなければ何も示さず、選択を外したデータの項目も示さない', async () => {
    const user = await openDialog([
      createOmission({
        detail: '',
        label: 'big.txt',
        reason: 'attachmentTotal',
        section: 'aiChat',
      }),
    ])
    expect(screen.getByText(/合計の上限 32 MiB/)).toBeVisible()
    await user.click(screen.getByRole('checkbox', { name: 'AIチャット履歴' }))
    expect(screen.queryByText(/書き出さない項目/)).toBeNull()
  })

  it('全タブを除いてドメインごと消えた場合も示し、そのドメインの選択を外したときだけ消す', async () => {
    const user = await openDialog(
      [createOmission({ collectionIds: ['removed-domain'] })],
      [{ id: 'removed-domain', name: 'removed.example' }],
    )
    const title = '上限を超えるため書き出さない項目: 1件'
    expect(screen.getByText(title)).toBeVisible()

    const domain = screen.getByRole('checkbox', { name: 'removed.example' })
    expect(domain).toBeChecked()
    await user.click(domain)
    expect(screen.queryByText(title)).toBeNull()
    await user.click(domain)
    expect(screen.getByText(title)).toBeVisible()
  })

  it('項目が多い場合はページを分け、名前のない項目は URL で示す', async () => {
    const user = await openDialog(
      Array.from({ length: 21 }, (_, index) =>
        createOmission({
          detail: `https://example.com/${index}`,
          id: `url-${index}`,
          label: '',
        }),
      ),
    )
    const pages = screen.getByRole('navigation', {
      name: '除いた項目のページ',
    })
    const list = screen.getByRole('list', {
      name: 'バックアップから除いた項目',
    })
    expect(within(list).getAllByRole('listitem')).toHaveLength(20)
    await user.click(within(pages).getByRole('button', { name: '次へ' }))
    expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    expect(list).toHaveTextContent('https://example.com/20')
    await user.click(within(pages).getByRole('button', { name: '前へ' }))
    expect(within(list).getAllByRole('listitem')).toHaveLength(20)
  })

  it.each([
    [
      'nameBytes',
      BACKUP_RESOURCE_LIMITS.maxNameBytes,
      '上限を超えているため、書き出せません: プロジェクト・カテゴリ・グループの名前の長さ（現在 4.1 KiB、上限 4 KiB）',
    ],
    [
      'urls',
      BACKUP_RESOURCE_LIMITS.maxUrls,
      '上限を超えているため、書き出せません: URL（現在 100,001、上限 100,000）',
    ],
  ] as const)(
    '除いても解消しない上限（%s）では、原因の項目を示す',
    async (resource, limit, message) => {
      vi.mocked(exportBackupV2).mockRejectedValue(
        new BackupResourceLimitError({
          code: 'BACKUP_RESOURCE_LIMIT_EXCEEDED',
          diagnostic: { actual: limit + 1, limit, resource },
        }),
      )
      const user = userEvent.setup()
      render(<ExportBackupDialog />)
      await user.click(screen.getByRole('button', { name: /エクスポート/ }))
      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith(message)
      })
    },
  )

  it('測定できない値では、通常の失敗として知らせる', async () => {
    vi.mocked(exportBackupV2).mockRejectedValue(
      new BackupResourceLimitError({
        code: 'INVALID_BACKUP',
        diagnostic: { limit: 1, resource: 'urls' },
      }),
    )
    const user = userEvent.setup()
    render(<ExportBackupDialog />)
    await user.click(screen.getByRole('button', { name: /エクスポート/ }))
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        getMessages('ja')['options.importExport.exportError'],
      )
    })
  })
})
