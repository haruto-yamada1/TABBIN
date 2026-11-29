import { describe, expect, it, vi } from 'vitest'

import { BrowserOpenError } from '@/contexts/saved-tabs/application/errors/BrowserOpenError'
import { UrlOpeningPostProcessingError } from '@/contexts/saved-tabs/application/errors/UrlOpeningPostProcessingError'
import type { BrowserTabPort } from '@/contexts/saved-tabs/application/ports/BrowserTabPort'
import { createUrlRecord } from '@/contexts/saved-tabs/domain/entities/UrlRecord'
import { SavedTabsDomainError } from '@/contexts/saved-tabs/domain/errors/SavedTabsDomainError'
import type { CustomProjectRepository } from '@/contexts/saved-tabs/domain/repositories/CustomProjectRepository'
import type { TabGroupRepository } from '@/contexts/saved-tabs/domain/repositories/TabGroupRepository'
import type { UrlRecordRepository } from '@/contexts/saved-tabs/domain/repositories/UrlRecordRepository'
import type { UserSettingsRepository } from '@/contexts/saved-tabs/domain/repositories/UserSettingsRepository'
import { defaultUserSettings } from '@/contexts/saved-tabs/domain/services/UserSettingsDefaults'
import {
  createCustomProject,
  createTabGroup,
} from '@/contexts/saved-tabs/testing/createCurrentCollectionFixtures'

import { createOpenSavedUrlUseCase } from './OpenSavedUrlUseCase'

type Repositories = {
  userSettingsRepository: UserSettingsRepository
  tabGroupRepository: TabGroupRepository
  urlRecordRepository: UrlRecordRepository
  customProjectRepository: CustomProjectRepository
  tabGroups: ReturnType<typeof createTabGroup>[]
  urlRecords: ReturnType<typeof createUrlRecord>[]
  customProjects: ReturnType<typeof createCustomProject>[]
}

const createInMemoryRepositories = (
  initial: {
    tabGroups?: ReturnType<typeof createTabGroup>[]
    urlRecords?: ReturnType<typeof createUrlRecord>[]
    customProjects?: ReturnType<typeof createCustomProject>[]
  } = {},
): Repositories => {
  const tabGroups: ReturnType<typeof createTabGroup>[] = [
    ...(initial.tabGroups ?? []),
  ]
  const urlRecords: ReturnType<typeof createUrlRecord>[] = [
    ...(initial.urlRecords ?? []),
  ]
  const customProjects: ReturnType<typeof createCustomProject>[] = [
    ...(initial.customProjects ?? []),
  ]
  const tabGroupRepository: TabGroupRepository = {
    findAll: async () => [...tabGroups],

    findById: async (id) => tabGroups.find((group) => group.id === id) ?? null,
    findRawDomainById: vi.fn(async () => null),
    findRawTabGroupById: vi.fn(async () => null),

    removeByIds: async (ids) => {
      const idSet = new Set(ids.map((id) => id))
      const next = tabGroups.filter((group) => !idSet.has(group.id))
      tabGroups.splice(0, tabGroups.length, ...next)
    },

    saveAll: async (groups) => {
      tabGroups.splice(0, tabGroups.length, ...groups)
    },
  }
  const urlRecordRepository: UrlRecordRepository = {
    findAll: async () => [...urlRecords],

    findById: async (id) =>
      urlRecords.find((record) => record.id === id) ?? null,

    removeByIds: async (ids) => {
      const idSet = new Set(ids.map((id) => id))
      const next = urlRecords.filter((record) => !idSet.has(record.id))
      urlRecords.splice(0, urlRecords.length, ...next)
    },

    saveAll: async (records) => {
      urlRecords.splice(0, urlRecords.length, ...records)
    },
  }
  const customProjectRepository: CustomProjectRepository = {
    findAll: async () => [...customProjects],

    findById: async (id) =>
      customProjects.find((project) => project.id === id) ?? null,

    removeByIds: async (ids) => {
      const idSet = new Set(ids.map((id) => id))
      const next = customProjects.filter((project) => !idSet.has(project.id))
      customProjects.splice(0, customProjects.length, ...next)
    },

    saveAll: async (projects) => {
      customProjects.splice(0, customProjects.length, ...projects)
    },

    findOrder: async () => [],

    saveOrder: async () => undefined,
  }
  return {
    userSettingsRepository: {
      findAll: async () => ({
        ...defaultUserSettings,
        removeTabAfterExternalDrop: true,
      }),
      save: async () => undefined,
    },
    customProjectRepository,
    customProjects,
    tabGroupRepository,
    tabGroups,
    urlRecordRepository,
    urlRecords,
  }
}

const createSpyBrowserTabPort = (): {
  port: BrowserTabPort
  opened: { url: string }[]
} => {
  const opened: { url: string }[] = []
  const port: BrowserTabPort = {
    open: async (input) => {
      opened.push(input)
      return { url: input.url }
    },
  }
  return { opened, port }
}

const baseSettings = {
  removeTabAfterExternalDrop: false,
  removeTabAfterOpen: false,
}

describe('OpenSavedUrlUseCase', () => {
  it('settings read rejection prevents opening and all persistence mutations', async () => {
    const record = createUrlRecord({
      id: 'url-1',
      title: 'A',
      url: 'https://example.com/a',
      savedAt: 1,
    })
    const repos = createInMemoryRepositories({ urlRecords: [record] })
    const failure = new Error('Settings unavailable')
    vi.spyOn(repos.userSettingsRepository, 'findAll').mockRejectedValue(failure)
    const remove = vi.spyOn(repos.urlRecordRepository, 'removeByIds')
    const saveGroups = vi.spyOn(repos.tabGroupRepository, 'saveAll')
    const saveProjects = vi.spyOn(repos.customProjectRepository, 'saveAll')
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
    })
    await expect(
      useCase({
        urlRecordId: record.id,
        origin: 'click',
        settings: {
          removeTabAfterOpen: true,
          removeTabAfterExternalDrop: true,
        },
      }),
    ).rejects.toBe(failure)
    expect(browser.opened).toEqual([])
    expect(remove).not.toHaveBeenCalled()
    expect(saveGroups).not.toHaveBeenCalled()
    expect(saveProjects).not.toHaveBeenCalled()
  })

  it.each(['click', 'externalDrop'] as const)(
    '%s: verified no-delete policy overrides stale UI settings',
    async (origin) => {
      const record = createUrlRecord({
        id: 'url-1',
        title: 'A',
        url: 'https://example.com/a',
        savedAt: 1,
      })
      const repos = createInMemoryRepositories({ urlRecords: [record] })
      vi.spyOn(repos.userSettingsRepository, 'findAll').mockResolvedValue({
        ...defaultUserSettings,
        removeTabAfterOpen: false,
        removeTabAfterExternalDrop: false,
      })
      const browser = createSpyBrowserTabPort()
      const useCase = createOpenSavedUrlUseCase({
        ...repos,
        browserTabPort: browser.port,
      })
      await expect(
        useCase({
          urlRecordId: record.id,
          origin,
          settings: {
            removeTabAfterOpen: true,
            removeTabAfterExternalDrop: true,
          },
        }),
      ).resolves.toMatchObject({ removedUrlRecordId: null })
      expect(repos.urlRecords).toEqual([record])
      expect(browser.opened).toEqual([{ url: record.url }])
    },
  )

  it.each(['tabGroupSave', 'projectSave', 'recordRemove'] as const)(
    '開いた後の %s 失敗でも確認済み URL を保持して安全なエラーを返す',
    async (failure) => {
      const record = createUrlRecord({
        id: 'url-1',
        savedAt: 1,
        title: 'A',
        url: 'https://example.com',
      })
      const group = createTabGroup({
        domain: 'example.com',
        id: 'group-1',
        memberships: [{ urlId: record.id }],
      })
      const project = createCustomProject({
        id: 'project-1',
        name: 'P',
        memberships: [{ urlId: record.id }],
      })
      const repos = createInMemoryRepositories({
        customProjects: [project],
        tabGroups: [group],
        urlRecords: [record],
      })
      const diagnostics = new Error('private persistence diagnostics')
      if (failure === 'tabGroupSave') {
        vi.spyOn(repos.tabGroupRepository, 'saveAll').mockRejectedValue(
          diagnostics,
        )
      } else if (failure === 'projectSave') {
        vi.spyOn(repos.customProjectRepository, 'saveAll').mockRejectedValue(
          diagnostics,
        )
      } else {
        vi.spyOn(repos.urlRecordRepository, 'removeByIds').mockRejectedValue(
          diagnostics,
        )
      }
      const browserTabPort = {
        open: vi.fn(async () => ({ url: 'https://example.com/' })),
      }
      const useCase = createOpenSavedUrlUseCase({ ...repos, browserTabPort })

      const result = useCase({
        origin: 'click',
        settings: { ...baseSettings, removeTabAfterOpen: true },
        urlRecordId: record.id,
      })

      await expect(result).rejects.toBeInstanceOf(UrlOpeningPostProcessingError)
      await expect(result).rejects.toMatchObject({
        name: 'UrlOpeningPostProcessingError',
        message: 'URL opening succeeded, but updating saved URLs failed.',
        openedUrls: ['https://example.com/'],
        failedUrls: [],
      })
      await expect(result).rejects.not.toHaveProperty('cause')
      expect(browserTabPort.open).toHaveBeenCalledOnce()
    },
  )

  it('開く前の repository 失敗は確認済みの成功として扱わない', async () => {
    const repos = createInMemoryRepositories()
    const error = new Error('lookup failure')
    vi.spyOn(repos.urlRecordRepository, 'findById').mockRejectedValue(error)
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
    })

    await expect(
      useCase({
        origin: 'click',
        settings: baseSettings,
        urlRecordId: 'url-1',
      }),
    ).rejects.toBe(error)
    expect(browser.opened).toStrictEqual([])
  })

  it('単体のブラウザ失敗は後処理エラーで包まず分類を保持する', async () => {
    const record = createUrlRecord({
      id: 'url-1',
      savedAt: 1,
      title: 'A',
      url: 'https://example.com/a',
    })
    const error = new BrowserOpenError('permission')
    const useCase = createOpenSavedUrlUseCase({
      ...createInMemoryRepositories({ urlRecords: [record] }),
      browserTabPort: { open: vi.fn().mockRejectedValue(error) },
    })

    await expect(
      useCase({
        origin: 'click',
        settings: baseSettings,
        urlRecordId: record.id,
      }),
    ).rejects.toBe(error)
  })

  it('BrowserTabPort.open を呼び出して URL を開く', async () => {
    const url = createUrlRecord({
      id: 'url-1',
      savedAt: 1,
      title: 'A',
      url: 'https://example.com/a',
    })
    const repos = createInMemoryRepositories({ urlRecords: [url] })
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
    })

    const result = await useCase({
      origin: 'click',
      settings: baseSettings,
      urlRecordId: url.id,
    })

    expect(browser.opened).toStrictEqual([{ url: 'https://example.com/a' }])
    expect(result.openedUrl).toBe('https://example.com/a')
  })

  it('設定 OFF のときは UrlRecord を削除せず snapshot も null', async () => {
    const url = createUrlRecord({
      id: 'url-1',
      savedAt: 1,
      title: 'A',
      url: 'https://example.com/a',
    })
    const repos = createInMemoryRepositories({ urlRecords: [url] })
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
    })

    const result = await useCase({
      origin: 'click',
      settings: baseSettings,
      urlRecordId: url.id,
    })

    expect(result.removedUrlRecordId).toBeNull()
    expect(result.removedUrlRecord).toBeNull()
    expect(result.snapshot).toBeNull()
    expect(repos.urlRecords.map((record) => record.id)).toStrictEqual([url.id])
  })

  it('設定 ON のときは該当 UrlRecord を TabGroup から外し、UrlRecord も削除する', async () => {
    const url = createUrlRecord({
      id: 'url-1',
      savedAt: 1,
      title: 'A',
      url: 'https://example.com/a',
    })
    const group = createTabGroup({
      domain: 'example.com',
      id: 'group-1',
      memberships: ['url-1'].map((urlId) => ({ urlId })),
    })
    const repos = createInMemoryRepositories({
      tabGroups: [group],
      urlRecords: [url],
    })
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
    })

    const result = await useCase({
      origin: 'click',
      settings: { ...baseSettings, removeTabAfterOpen: true },
      urlRecordId: url.id,
    })

    expect(result.removedUrlRecordId).toBe(url.id)
    expect(result.removedUrlRecord?.id).toBe(url.id)
    expect(result.snapshot).not.toBeNull()
    expect(repos.urlRecords).toStrictEqual([])
    // 空になった TabGroup は removeUrlRecordIdsFromTabGroups 側で除外される
    expect(repos.tabGroups).toStrictEqual([])
  })

  it('TabGroup と CustomProject の両方から外した UrlRecord を孤立させず削除する', async () => {
    const url = createUrlRecord({
      id: 'url-1',
      savedAt: 1,
      title: 'A',
      url: 'https://example.com/a',
    })
    const group = createTabGroup({
      domain: 'example.com',
      id: 'group-1',
      memberships: ['url-1'].map((urlId) => ({ urlId })),
    })
    const project = createCustomProject({
      categories: ['research'],
      createdAt: 1,
      id: 'project-1',
      name: 'Project',
      updatedAt: 1,
      memberships: ['url-1'].map((urlId) => ({ urlId })),
    })
    const repos = createInMemoryRepositories({
      customProjects: [project],
      tabGroups: [group],
      urlRecords: [url],
    })
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
    })

    const result = await useCase({
      origin: 'click',
      settings: { ...baseSettings, removeTabAfterOpen: true },
      urlRecordId: url.id,
    })

    expect(result.removedUrlRecordId).toBe(url.id)
    expect(result.removedUrlRecord?.id).toBe(url.id)
    expect(repos.urlRecords).toStrictEqual([])
    expect(repos.tabGroups).toStrictEqual([])
    expect(repos.customProjects).toStrictEqual([
      expect.objectContaining({ memberships: [] }),
    ])
  })

  it('複数 TabGroup すべてから外した UrlRecord を孤立させず削除する', async () => {
    const url = createUrlRecord({
      id: 'url-1',
      savedAt: 1,
      title: 'A',
      url: 'https://example.com/a',
    })
    const sourceGroup = createTabGroup({
      domain: 'example.com',
      id: 'group-1',
      memberships: ['url-1'].map((urlId) => ({ urlId })),
    })
    const otherGroup = createTabGroup({
      domain: 'other.com',
      id: 'group-2',
      memberships: ['url-1'].map((urlId) => ({ urlId })),
    })
    const repos = createInMemoryRepositories({
      tabGroups: [sourceGroup, otherGroup],
      urlRecords: [url],
    })
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
    })

    const result = await useCase({
      origin: 'click',
      settings: { ...baseSettings, removeTabAfterOpen: true },
      urlRecordId: url.id,
    })

    expect(result.removedUrlRecordId).toBe(url.id)
    expect(repos.urlRecords).toStrictEqual([])
    expect(repos.tabGroups).toStrictEqual([])
  })

  it('externalDrop のときは removeTabAfterExternalDrop 設定を参照する', async () => {
    const url = createUrlRecord({
      id: 'url-1',
      savedAt: 1,
      title: 'A',
      url: 'https://example.com/a',
    })
    const group = createTabGroup({
      domain: 'example.com',
      id: 'group-1',
      memberships: ['url-1'].map((urlId) => ({ urlId })),
    })
    const repos = createInMemoryRepositories({
      tabGroups: [group],
      urlRecords: [url],
    })
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
    })

    const result = await useCase({
      origin: 'externalDrop',
      settings: { ...baseSettings, removeTabAfterExternalDrop: true },
      urlRecordId: url.id,
    })

    expect(result.removedUrlRecordId).toBe(url.id)
  })

  it.each(['click', 'externalDrop'] as const)(
    '%s: favorite protection が ON ならお気に入りを自動削除しない',
    async (origin) => {
      const favorite = createUrlRecord({
        id: 'url-favorite',
        isFavorite: true,
        savedAt: 1,
        title: 'Favorite',
        url: 'https://example.com/favorite',
      })
      const group = createTabGroup({
        domain: 'example.com',
        id: 'group-1',
        memberships: [{ urlId: favorite.id }],
      })
      const repos = createInMemoryRepositories({
        tabGroups: [group],
        urlRecords: [favorite],
      })
      vi.spyOn(repos.userSettingsRepository, 'findAll').mockResolvedValue({
        ...defaultUserSettings,
        protectFavoriteFromAutoRemoval: true,
        removeTabAfterExternalDrop: true,
        removeTabAfterOpen: true,
      })
      const browser = createSpyBrowserTabPort()
      const useCase = createOpenSavedUrlUseCase({
        ...repos,
        browserTabPort: browser.port,
      })

      const result = await useCase({
        origin,
        settings: {
          removeTabAfterExternalDrop: true,
          removeTabAfterOpen: true,
        },
        urlRecordId: favorite.id,
      })

      expect(browser.opened).toStrictEqual([{ url: favorite.url }])
      expect(result).toMatchObject({
        removedUrlRecord: null,
        removedUrlRecordId: null,
        snapshot: null,
      })
      expect(repos.urlRecords).toStrictEqual([favorite])
      expect(
        repos.tabGroups[0]?.memberships.map(({ urlId }) => urlId),
      ).toStrictEqual([favorite.id])
    },
  )

  it.each(['click', 'externalDrop'] as const)(
    '%s: favorite protection が OFF なら既存の削除設定に従う',
    async (origin) => {
      const favorite = createUrlRecord({
        id: 'url-favorite',
        isFavorite: true,
        savedAt: 1,
        title: 'Favorite',
        url: 'https://example.com/favorite',
      })
      const group = createTabGroup({
        domain: 'example.com',
        id: 'group-1',
        memberships: [{ urlId: favorite.id }],
      })
      const repos = createInMemoryRepositories({
        tabGroups: [group],
        urlRecords: [favorite],
      })
      vi.spyOn(repos.userSettingsRepository, 'findAll').mockResolvedValue({
        ...defaultUserSettings,
        protectFavoriteFromAutoRemoval: false,
        removeTabAfterExternalDrop: true,
        removeTabAfterOpen: true,
      })
      const browser = createSpyBrowserTabPort()
      const useCase = createOpenSavedUrlUseCase({
        ...repos,
        browserTabPort: browser.port,
      })

      const result = await useCase({
        origin,
        settings: {
          removeTabAfterExternalDrop: true,
          removeTabAfterOpen: true,
        },
        urlRecordId: favorite.id,
      })

      expect(result.removedUrlRecordId).toBe(favorite.id)
      expect(repos.urlRecords).toStrictEqual([])
      expect(repos.tabGroups).toStrictEqual([])
    },
  )

  it('favorite protection の既定 ON は旧設定（キーなし）でも適用される', async () => {
    const favorite = createUrlRecord({
      id: 'url-favorite',
      isFavorite: true,
      savedAt: 1,
      title: 'Favorite',
      url: 'https://example.com/favorite',
    })
    const repos = createInMemoryRepositories({ urlRecords: [favorite] })
    vi.spyOn(repos.userSettingsRepository, 'findAll').mockResolvedValue({
      ...defaultUserSettings,
      removeTabAfterOpen: true,
    })
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: createSpyBrowserTabPort().port,
    })

    const result = await useCase({
      origin: 'click',
      settings: { ...baseSettings, removeTabAfterOpen: true },
      urlRecordId: favorite.id,
    })

    expect(result.removedUrlRecordId).toBeNull()
    expect(repos.urlRecords).toStrictEqual([favorite])
  })

  it('CustomProject の urlIds が一部だけ削除対象なら更新して保存する', async () => {
    const urlToOpen = createUrlRecord({
      id: 'url-1',
      savedAt: 1,
      title: 'A',
      url: 'https://example.com/a',
    })
    const urlKept = createUrlRecord({
      id: 'url-2',
      savedAt: 1,
      title: 'B',
      url: 'https://example.com/b',
    })
    const group = createTabGroup({
      domain: 'example.com',
      id: 'group-1',
      memberships: ['url-1', 'url-2'].map((urlId) => ({ urlId })),
    })
    const project = createCustomProject({
      categories: ['research'],
      createdAt: 1,
      id: 'project-1',
      name: 'Project',
      updatedAt: 1,
      memberships: ['url-1', 'url-2'].map((urlId) => ({ urlId })),
    })
    const repos = createInMemoryRepositories({
      customProjects: [project],
      tabGroups: [group],
      urlRecords: [urlToOpen, urlKept],
    })
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
    })

    await useCase({
      origin: 'click',
      settings: { ...baseSettings, removeTabAfterOpen: true },
      urlRecordId: urlToOpen.id,
    })

    // urlIds から url-1 だけ削除された状態になる
    const afterProject = repos.customProjects[0]
    expect(afterProject?.memberships.map(({ urlId }) => urlId)).toStrictEqual([
      urlKept.id,
    ])
  })

  it('CustomProject にしか参照されていない UrlRecord も削除する', async () => {
    const url = createUrlRecord({
      id: 'url-1',
      savedAt: 1,
      title: 'A',
      url: 'https://example.com/a',
    })
    const project = createCustomProject({
      categories: ['research'],
      createdAt: 1,
      id: 'project-1',
      name: 'Project',
      updatedAt: 1,
      memberships: ['url-1'].map((urlId) => ({ urlId })),
    })
    const repos = createInMemoryRepositories({
      customProjects: [project],
      urlRecords: [url],
    })
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
    })

    const result = await useCase({
      origin: 'click',
      settings: { ...baseSettings, removeTabAfterOpen: true },
      urlRecordId: url.id,
    })

    // UrlRecord 自体は CustomProject のみからの参照なので削除される
    expect(result.removedUrlRecordId).toBe(url.id)
    expect(repos.urlRecords).toStrictEqual([])
  })

  it('関係ない CustomProject は変更しない（残 project の urlIds はそのまま）', async () => {
    const url = createUrlRecord({
      id: 'url-1',
      savedAt: 1,
      title: 'A',
      url: 'https://example.com/a',
    })
    const otherUrl = createUrlRecord({
      id: 'url-other',
      savedAt: 1,
      title: 'B',
      url: 'https://other.example.com/b',
    })
    const group = createTabGroup({
      domain: 'example.com',
      id: 'group-1',
      memberships: ['url-1'].map((urlId) => ({ urlId })),
    })
    const unrelatedProject = createCustomProject({
      categories: ['research'],
      createdAt: 1,
      id: 'project-unrelated',
      name: 'Unrelated',
      updatedAt: 1,
      memberships: ['url-other'].map((urlId) => ({ urlId })),
    })
    const repos = createInMemoryRepositories({
      customProjects: [unrelatedProject],
      tabGroups: [group],
      urlRecords: [url, otherUrl],
    })
    const saveSpy = vi.spyOn(repos.customProjectRepository, 'saveAll')
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
    })

    await useCase({
      origin: 'click',
      settings: { ...baseSettings, removeTabAfterOpen: true },
      urlRecordId: url.id,
    })

    // 関係ない CustomProject は変化しないので saveAll は呼ばれない
    expect(saveSpy).not.toHaveBeenCalled()
    expect(
      repos.customProjects[0]?.memberships.map(({ urlId }) => urlId),
    ).toStrictEqual([otherUrl.id])
  })

  it('どの TabGroup / CustomProject からも参照されていない UrlRecord も削除する', async () => {
    const orphan = createUrlRecord({
      id: 'url-orphan',
      savedAt: 1,
      title: 'O',
      url: 'https://orphan.example.com/',
    })
    const repos = createInMemoryRepositories({ urlRecords: [orphan] })
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
    })

    const result = await useCase({
      origin: 'click',
      settings: { ...baseSettings, removeTabAfterOpen: true },
      urlRecordId: orphan.id,
    })

    expect(result.removedUrlRecordId).toBe(orphan.id)
    expect(repos.urlRecords).toStrictEqual([])
  })

  it('存在しない UrlRecordId を指定すると SavedTabsDomainError を投げる', async () => {
    const repos = createInMemoryRepositories()
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
    })

    await expect(
      useCase({
        origin: 'click',
        settings: baseSettings,
        urlRecordId: 'missing' as never,
      }),
    ).rejects.toBeInstanceOf(SavedTabsDomainError)
    // 開かない
    expect(browser.opened).toStrictEqual([])
  })

  it('TabGroup から URL を一つだけ削除してグループ自体は残る場合も saveAll が呼ばれる', async () => {
    const urlToOpen = createUrlRecord({
      id: 'url-1',
      savedAt: 1,
      title: 'A',
      url: 'https://example.com/a',
    })
    const urlKept = createUrlRecord({
      id: 'url-2',
      savedAt: 1,
      title: 'B',
      url: 'https://example.com/b',
    })
    const group = createTabGroup({
      domain: 'example.com',
      id: 'group-1',
      memberships: ['url-1', 'url-2'].map((urlId) => ({ urlId })),
    })
    const repos = createInMemoryRepositories({
      tabGroups: [group],
      urlRecords: [urlToOpen, urlKept],
    })
    const saveSpy = vi.spyOn(repos.tabGroupRepository, 'saveAll')
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
    })

    await useCase({
      origin: 'click',
      settings: { ...baseSettings, removeTabAfterOpen: true },
      urlRecordId: urlToOpen.id,
    })

    expect(saveSpy).toHaveBeenCalledTimes(1)
    expect(
      repos.tabGroups[0]?.memberships.map(({ urlId }) => urlId),
    ).toStrictEqual([urlKept.id])
  })

  it('TabGroup の内容が変わらないときは saveAll を呼ばない', async () => {
    const url = createUrlRecord({
      id: 'url-1',
      savedAt: 1,
      title: 'A',
      url: 'https://example.com/a',
    })
    const group = createTabGroup({
      domain: 'example.com',
      id: 'group-1',
      memberships: ['url-1'].map((urlId) => ({ urlId })),
    })
    const repos = createInMemoryRepositories({
      tabGroups: [group],
      urlRecords: [url],
    })
    const saveSpy = vi.spyOn(repos.tabGroupRepository, 'saveAll')
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
    })

    // 設定 OFF なので削除も saveAll も走らない
    await useCase({
      origin: 'click',
      settings: baseSettings,
      urlRecordId: url.id,
    })

    expect(saveSpy).not.toHaveBeenCalled()
  })
})

describe('OpenSavedUrlUseCase focusExistingOpenTab (issue #1044)', () => {
  const createRecord = () =>
    createUrlRecord({
      id: 'url-1',
      title: 'A',
      url: 'https://example.com/a',
      savedAt: 1,
    })

  const enableFocus = (repos: Repositories) => {
    vi.spyOn(repos.userSettingsRepository, 'findAll').mockResolvedValue({
      ...defaultUserSettings,
      focusExistingOpenTab: true,
      removeTabAfterOpen: true,
      removeTabAfterExternalDrop: false,
    })
  }

  it('ON で一致する既存タブがあれば新規タブを作らず削除もしない', async () => {
    const record = createRecord()
    const repos = createInMemoryRepositories({ urlRecords: [record] })
    enableFocus(repos)
    const browser = createSpyBrowserTabPort()
    const activateTab = vi.fn(async () => true)
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
      existingTabActivationPort: {
        activateTab,
        listOpenTabs: async () => [
          {
            active: false,
            id: 42,
            isCurrentWindow: true,
            url: record.url,
            windowId: 10,
          },
        ],
      },
    })
    const result = await useCase({
      origin: 'click',
      settings: baseSettings,
      urlRecordId: record.id,
    })
    expect(result).toMatchObject({
      openedUrl: record.url,
      outcome: 'focusedExistingTab',
      removedUrlRecordId: null,
      snapshot: null,
    })
    expect(activateTab).toHaveBeenCalledWith({
      expectedUrl: record.url,
      tabId: 42,
      windowId: 10,
    })
    expect(browser.opened).toEqual([])
    expect(repos.urlRecords).toEqual([record])
  })

  it('ON でも一致がなければ従来どおり新規タブを開く', async () => {
    const record = createRecord()
    const repos = createInMemoryRepositories({ urlRecords: [record] })
    enableFocus(repos)
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
      existingTabActivationPort: {
        activateTab: vi.fn(async () => true),
        listOpenTabs: async () => [],
      },
    })
    const result = await useCase({
      origin: 'click',
      settings: baseSettings,
      urlRecordId: record.id,
    })
    expect(result.outcome).toBe('openedNewTab')
    expect(browser.opened).toEqual([{ url: record.url }])
  })

  it('活性化が直前確認で失敗したら新規タブへフォールバックする', async () => {
    const record = createRecord()
    const repos = createInMemoryRepositories({ urlRecords: [record] })
    enableFocus(repos)
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
      existingTabActivationPort: {
        activateTab: vi.fn(async () => false),
        listOpenTabs: async () => [
          {
            active: false,
            id: 42,
            isCurrentWindow: true,
            url: record.url,
            windowId: 10,
          },
        ],
      },
    })
    const result = await useCase({
      origin: 'click',
      settings: baseSettings,
      urlRecordId: record.id,
    })
    expect(result.outcome).toBe('openedNewTab')
    expect(browser.opened).toEqual([{ url: record.url }])
  })

  it('候補取得が失敗しても新規タブへフォールバックする', async () => {
    const record = createRecord()
    const repos = createInMemoryRepositories({ urlRecords: [record] })
    enableFocus(repos)
    const browser = createSpyBrowserTabPort()
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
      existingTabActivationPort: {
        activateTab: vi.fn(async () => true),
        listOpenTabs: async () => {
          throw new Error('tabs.query unavailable')
        },
      },
    })
    const result = await useCase({
      origin: 'click',
      settings: baseSettings,
      urlRecordId: record.id,
    })
    expect(result.outcome).toBe('openedNewTab')
    expect(browser.opened).toEqual([{ url: record.url }])
  })

  it('OFF のときは既存タブを探さず新規タブを開く', async () => {
    const record = createRecord()
    const repos = createInMemoryRepositories({ urlRecords: [record] })
    const browser = createSpyBrowserTabPort()
    const listOpenTabs = vi.fn(async () => [
      {
        active: false,
        id: 42,
        isCurrentWindow: true,
        url: record.url,
        windowId: 10,
      },
    ])
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
      existingTabActivationPort: {
        activateTab: vi.fn(async () => true),
        listOpenTabs,
      },
    })
    const result = await useCase({
      origin: 'click',
      settings: baseSettings,
      urlRecordId: record.id,
    })
    expect(result.outcome).toBe('openedNewTab')
    expect(listOpenTabs).not.toHaveBeenCalled()
    expect(browser.opened).toEqual([{ url: record.url }])
  })

  it('externalDrop では ON でも既存タブへ移動しない', async () => {
    const record = createRecord()
    const repos = createInMemoryRepositories({ urlRecords: [record] })
    enableFocus(repos)
    const browser = createSpyBrowserTabPort()
    const listOpenTabs = vi.fn(async () => [])
    const useCase = createOpenSavedUrlUseCase({
      ...repos,
      browserTabPort: browser.port,
      existingTabActivationPort: {
        activateTab: vi.fn(async () => true),
        listOpenTabs,
      },
    })
    const result = await useCase({
      origin: 'externalDrop',
      settings: baseSettings,
      urlRecordId: record.id,
    })
    expect(result.outcome).toBe('openedNewTab')
    expect(listOpenTabs).not.toHaveBeenCalled()
  })
})
