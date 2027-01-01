import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

import { savedTabsDefaultUserSettings } from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDefaultsDto'
import { UrlOpeningPostProcessingError } from '@/contexts/saved-tabs/application/errors/UrlOpeningPostProcessingError'
import {
  createSavedTabsCustomProjectDto,
  createSavedTabsTabGroupDto,
  createSavedTabsParentCategoryDto,
} from '@/contexts/saved-tabs/application/testing/SavedTabsPresentationFixtures'
import {
  createSavedTabsPresentationPortsStub,
  createSavedTabsUseCasesStub,
} from '@/contexts/saved-tabs/application/testing/SavedTabsPresentationStubs'
import { I18nProvider } from '@/features/i18n/context/I18nProvider'
import { getMessage } from '@/features/i18n/lib/language'

import { SavedTabsSidePanel } from './SavedTabsSidePanel'

afterEach(cleanup)

const item = {
  id: 'url-1',
  url: 'https://guide.example/a',
  title: '開発ガイド',
  savedAt: 1,
}
const group = createSavedTabsTabGroupDto({
  id: 'group',
  domain: 'guide.example',
  urlIds: [item.id],
  parentCategoryId: 'docs',
  urls: [{ ...item, subCategory: '設計' }],
})
const page = {
  tabGroups: [group],
  parentCategories: [
    createSavedTabsParentCategoryDto({
      id: 'docs',
      name: '資料',
      domains: ['group'],
    }),
  ],
  userSettings: {
    ...savedTabsDefaultUserSettings,
    enableCategories: true,
    removeTabAfterOpen: true,
  },
}
const project = createSavedTabsCustomProjectDto({
  id: 'project',
  name: '読書',
  urlIds: [item.id],
})

const mount = () => {
  const getSavedTabsPageData = vi.fn(async () => page)
  const openSavedUrl = vi.fn(async () => ({
    openedUrl: item.url,
    outcome: 'openedNewTab' as const,
    removedUrlRecordId: null,
    removedUrlRecord: null,
    snapshot: null,
  }))
  const useCases = createSavedTabsUseCasesStub({
    getSavedTabsPageData,
    openSavedUrl,
    getCustomProjects: async () => [project],
    getProjectSearchUrls: async () =>
      new Map([['project', [{ ...item, category: 'あとで読む' }]]]),
    loadTabGroupsWithUrls: async ({ tabGroups }) => ({ tabGroups }),
  })
  const save = vi.fn(async () => true)
  render(
    <I18nProvider
      value={{
        language: 'ja',
        languageSetting: 'ja',
        setLanguageSetting: async () => {},
        t: (key) => getMessage('ja', key),
      }}
    >
      <SavedTabsSidePanel
        deps={createSavedTabsPresentationPortsStub()}
        useCases={useCases}
        save={save}
        setBackground={vi.fn()}
      />
    </I18nProvider>,
  )
  const user = userEvent.setup()
  const search = async (value: string) => {
    const input = screen.getByRole('searchbox')
    await user.clear(input)
    await user.type(input, value)
  }
  return { save, openSavedUrl, getSavedTabsPageData, user, search }
}
const findItem = async () => screen.findByRole('button', { name: /開発ガイド/ })

it('親・子カテゴリを検索し、同じ検索語でカスタムの所属を絞り込む', async () => {
  const { user, search } = mount()
  await findItem()
  expect(screen.getByText('資料')).toBeVisible()
  await search('設計')
  await findItem()
  await search('存在しない')
  expect(screen.queryByText('開発ガイド')).toBeNull()
  await search('ガイド')
  await user.click(screen.getByRole('button', { name: /カスタム/ }))
  expect(await screen.findByText('あとで読む')).toBeVisible()
  await search('読書')
  await user.click(await findItem())
  expect(screen.getByRole('searchbox')).toHaveValue('読書')
})

it('単件復元は保存 ID と削除設定を渡し、後処理だけの失敗で再度開かない', async () => {
  const { openSavedUrl, user } = mount()
  openSavedUrl.mockRejectedValueOnce(
    new UrlOpeningPostProcessingError([item.url]),
  )
  await user.click(await findItem())
  expect(await screen.findByRole('alert')).toHaveTextContent('開きました')
  expect(openSavedUrl).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      urlRecordId: item.id,
      origin: 'click',
      settings: expect.objectContaining({ removeTabAfterOpen: true }),
    }),
  )
})

it('保存連打と保存対象なしを扱い、失敗後も検索語を維持する', async () => {
  const { save, user, search } = mount()
  await findItem()
  await search('ガイド')
  const button = screen.getByRole('button', { name: /現在のタブを保存/ })
  const pending = Promise.withResolvers<boolean>()
  save.mockReturnValueOnce(pending.promise)
  await user.dblClick(button)
  expect(button).toBeDisabled()
  pending.resolve(false)
  expect(await screen.findByRole('status')).toHaveTextContent('対象')
  expect(save).toHaveBeenCalledOnce()
  save.mockRejectedValueOnce(new Error('private'))
  await user.click(button)
  expect(await screen.findByRole('alert')).toHaveTextContent('保存できません')
  expect(screen.getByRole('searchbox')).toHaveValue('ガイド')
  await user.click(button)
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent('保存しました'),
  )
})

it('フォーカス復帰時の読込失敗を通知し、再試行で削除済みの項目を取り除く', async () => {
  const { getSavedTabsPageData, user } = mount()
  await findItem()
  getSavedTabsPageData.mockRejectedValueOnce(new Error('private'))
  fireEvent.focus(window)
  await user.click(await screen.findByRole('button', { name: '再読み込み' }))
  await findItem()
  getSavedTabsPageData.mockResolvedValueOnce({ ...page, tabGroups: [] })
  fireEvent.focus(window)
  await waitFor(() => expect(screen.queryByText('開発ガイド')).toBeNull())
})
