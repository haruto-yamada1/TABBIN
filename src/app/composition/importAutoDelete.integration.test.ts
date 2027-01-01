import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ALL_BACKUP_IMPORT_SECTIONS,
  BackupMapper,
  countImmediatelyExpiringUrls,
  createImportBackupV2UseCase,
  createPreImportRecoverySnapshotService,
  inspectBackupV2,
} from '@/contexts/backup/public-api'
import type {
  BackupImportSelection,
  BackupSnapshot,
} from '@/contexts/backup/public-api'
import { createReadyPersistenceOperationGateStub } from '@/contexts/saved-tabs/application/testing/PersistenceOperationGateStub'
import { createNativeIndexedDbSavedTabsRuntime } from '@/contexts/saved-tabs/infrastructure/composition/createIndexedDbSavedTabsUseCases'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceRecoverySnapshotRepository } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceRecoverySnapshotRepository'
import { IndexedDbPersistenceReplacementAdapter } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceReplacementAdapter'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import type { UserSettings } from '@/contexts/settings/public-api'
import { checkAndRemoveExpiredTabs } from '@/lib/background/expired-tabs'
import {
  defaultSettings,
  normalizeUserSettingsForStorage,
  readAutoDeletePeriodChoiceId,
  requireUserSettings,
  saveUserSettings,
} from '@/lib/storage/settings'

import type { BackgroundSavedTabsDataPlane } from './backgroundSavedTabsDataPlaneTypes'
import { createBackgroundSavedTabsIndexedDbDataPlane } from './backgroundSavedTabsIndexedDbDataPlane'
import {
  getOptionsBackupRecoveryRuntime,
  resetOptionsBackupRecoveryRuntimeForTesting,
} from './optionsBackupRecovery'
import { optionsActions } from './optionsPreferences'

const mocked = vi.hoisted(() => ({
  dataPlane: undefined as unknown,
}))
vi.mock('@/app/composition/backgroundSavedTabsDataPlane', () => ({
  getBackgroundSavedTabsDataPlane: () => mocked.dataPlane,
}))

const DAY_MS = 86_400_000
const now = Date.UTC(2027, 0, 1)
const URL_COUNT = 50

const createSnapshot = (
  prefix: string,
  savedAt: number,
  count = URL_COUNT,
): BackupSnapshot => ({
  analyticsViews: [],
  conversations: [],
  messages: [],
  revision: 0,
  savedTabs: {
    categories: [],
    collections: [
      {
        createdAt: savedAt,
        definition: { domain: 'https://example.com', type: 'domain' },
        id: 'domain',
        name: 'https://example.com',
        sortOrder: 1024,
        updatedAt: savedAt,
      },
    ],
    groups: [],
    memberships: Array.from({ length: count }, (_, index) => ({
      addedAt: savedAt,
      addedAtProvenance: 'exact' as const,
      collectionId: 'domain',
      sortOrder: (index + 1) * 1024,
      updatedAt: savedAt,
      urlId: `${prefix}-${index}`,
    })),
    urls: Array.from({ length: count }, (_, index) => ({
      firstSavedAt: savedAt,
      firstSavedAtProvenance: 'exact' as const,
      id: `${prefix}-${index}`,
      lastSavedAt: savedAt,
      lastSavedAtProvenance: 'exact' as const,
      normalizedUrl: `https://example.com/${prefix}/${index}`,
      title: `${prefix} ${index}`,
      updatedAt: savedAt,
      url: `https://example.com/${prefix}/${index}`,
    })),
  },
})

const createInspection = (snapshot: BackupSnapshot, settings: UserSettings) =>
  inspectBackupV2({
    appVersion: '2.0.0',
    data: BackupMapper.toBackupData(snapshot, settings),
    exportedAt: new Date(now - 90 * DAY_MS).toISOString(),
    schemaVersion: 2,
  })

const createFixture = () => {
  let stored: { readonly userSettings?: unknown } = {}
  const local = {
    get: vi.fn(async () => structuredClone(stored)),
    set: vi.fn(async (items: Readonly<Record<string, unknown>>) => {
      stored = { ...stored, ...structuredClone(items) }
    }),
  }
  vi.stubGlobal('chrome', {
    i18n: { getUILanguage: () => 'ja' },
    storage: { local },
  })
  const connectionManager = new IndexedDbConnectionManager({
    indexedDb: new IDBFactory(),
  })
  const operationGate = createReadyPersistenceOperationGateStub()
  const reader = new IndexedDbPersistenceSnapshotReader(
    connectionManager,
    operationGate,
  )
  const replacement = new IndexedDbPersistenceReplacementAdapter(
    connectionManager,
    operationGate,
  )
  let id = 0
  const generate = () => `generated-${++id}`
  const dataPlane: BackgroundSavedTabsDataPlane =
    createBackgroundSavedTabsIndexedDbDataPlane({
      idGenerator: generate,
      now: () => Date.now(),
      readExpiredUrls: async () => reader.readExpiredUrls(),
      readSnapshot: async () => reader.readVerifiedSavedTabsSnapshot(),
      session: createNativeIndexedDbSavedTabsRuntime({
        connectionManager,
        operationGate,
      }).session,
    })
  mocked.dataPlane = dataPlane
  const replaceAll = vi.fn(replacement.replaceAll.bind(replacement))
  const runtime = getOptionsBackupRecoveryRuntime({
    changePort: { publish: async () => undefined, subscribe: () => () => {} },
    clock: { now: () => Date.now() },
    createConnectionManager: () => connectionManager,
    createImportUseCase: createImportBackupV2UseCase,
    createRecoveryRepository: () =>
      new IndexedDbPersistenceRecoverySnapshotRepository(
        connectionManager,
        operationGate,
      ),
    createRecoveryService: createPreImportRecoverySnapshotService,
    createReplacement: () => ({ replaceAll }),
    createSnapshotReader: () => reader,
    estimateStorage: async () => ({ quota: 512 * 1024 * 1024, usage: 0 }),
    getBootstrap: () => ({ ready: async () => undefined }),
    getOperationGate: () => operationGate,
    idGenerator: { generate },
    normalizeUserSettings: normalizeUserSettingsForStorage,
    readAutoDeletePeriodChoiceId,
    readUserSettings: requireUserSettings,
    writeUserSettings: saveUserSettings,
  })
  return {
    local,
    readState: async () => {
      const { savedTabs } = await reader.readVerifiedSavedTabsSnapshot()
      return {
        archived: (await reader.readExpiredUrls()).length,
        savedAt: [...new Set(savedTabs.urls.map((url) => url.lastSavedAt))],
        urls: savedTabs.urls.length,
      }
    },
    replaceAll,
    runtime,
  }
}

const settingsWith = (
  autoDeletePeriod: NonNullable<UserSettings['autoDeletePeriod']>,
): UserSettings => ({ ...defaultSettings, autoDeletePeriod })

const select = (
  selection: Partial<BackupImportSelection>,
): BackupImportSelection => ({ ...ALL_BACKUP_IMPORT_SECTIONS, ...selection })

describe('古いバックアップの取り込みと自動削除 (#1311)', () => {
  const savedAt = now - 90 * DAY_MS
  const scanAfterImport = async () => {
    vi.setSystemTime(now + 30_000)
    await checkAndRemoveExpiredTabs()
  }
  const period = async () => (await requireUserSettings()).autoDeletePeriod

  beforeEach(() => {
    vi.useFakeTimers({ now, toFake: ['Date'] })
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    resetOptionsBackupRecoveryRuntimeForTesting()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it.each([
    ['設定も取り込む', select({})],
    ['設定は取り込まない', select({ userSettings: false })],
  ])(
    '%s場合も、選ばない限り取り込んだ URL は次の確認で消えない',
    async (_name, selection) => {
      const { readState, runtime } = createFixture()
      await saveUserSettings(settingsWith('30days'))

      await runtime.importBackupV2(
        createInspection(
          createSnapshot('old', savedAt),
          settingsWith('30days'),
        ),
        { current: await runtime.readImportCurrent(), selection },
      )
      await scanAfterImport()

      expect(await readState()).toStrictEqual({
        archived: 0,
        savedAt: [savedAt],
        urls: URL_COUNT,
      })
    },
  )

  it('自動削除を止めたことを結果で伝え、ほかの設定は変えない', async () => {
    const { runtime } = createFixture()
    await saveUserSettings({ ...settingsWith('30days'), showSavedTime: false })

    await expect(
      runtime.importBackupV2(
        createInspection(createSnapshot('old', savedAt), defaultSettings),
        {
          current: await runtime.readImportCurrent(),
          selection: select({ userSettings: false }),
        },
      ),
    ).resolves.toMatchObject({ autoDeletePaused: true })

    expect(await requireUserSettings()).toStrictEqual(
      normalizeUserSettingsForStorage({
        ...settingsWith('never'),
        showSavedTime: false,
      }),
    )
  })

  it.each([
    ['設定も取り込む', select({})],
    ['設定は取り込まない', select({ userSettings: false })],
  ])(
    '%s場合、利用者が選べば自動削除を続け、復元候補へ移す',
    async (_name, selection) => {
      const { readState, runtime } = createFixture()
      await saveUserSettings(settingsWith('30days'))

      const result = await runtime.importBackupV2(
        createInspection(
          createSnapshot('old', savedAt),
          settingsWith('30days'),
        ),
        {
          allowImmediateExpiry: true,
          current: await runtime.readImportCurrent(),
          selection,
        },
      )
      expect(result).not.toHaveProperty('autoDeletePaused')
      expect(await period()).toBe('30days')
      await scanAfterImport()

      expect(await readState()).toMatchObject({ archived: URL_COUNT, urls: 0 })
    },
  )

  it('期限内の URL だけなら自動削除の設定をそのまま取り込む', async () => {
    const { local, readState, runtime } = createFixture()
    await saveUserSettings(settingsWith('7days'))
    const current = await runtime.readImportCurrent()
    local.set.mockClear()

    const result = await runtime.importBackupV2(
      createInspection(
        createSnapshot('recent', now - DAY_MS),
        settingsWith('30days'),
      ),
      { current, selection: select({}) },
    )
    await scanAfterImport()

    expect(result).not.toHaveProperty('autoDeletePaused')
    expect(local.set).toHaveBeenCalledOnce()
    expect(await period()).toBe('30days')
    expect(await readState()).toMatchObject({ archived: 0, urls: URL_COUNT })
  })

  it('設定だけの取り込みでも、今ある URL がすぐに消えない', async () => {
    const { readState, replaceAll, runtime } = createFixture()
    await saveUserSettings(defaultSettings)
    await replaceAll(createSnapshot('current', savedAt))

    await runtime.importBackupV2(
      createInspection(createSnapshot('ignored', now), settingsWith('7days')),
      {
        current: await runtime.readImportCurrent(),
        selection: select({ savedTabs: false }),
      },
    )
    await scanAfterImport()

    expect(await period()).toBe('never')
    expect(await readState()).toMatchObject({ archived: 0, urls: URL_COUNT })
  })

  it('保存タブと設定を選ばなければ、自動削除の設定に触れない', async () => {
    const { local, replaceAll, runtime } = createFixture()
    await saveUserSettings(settingsWith('7days'))
    await replaceAll(createSnapshot('current', savedAt))
    const current = await runtime.readImportCurrent()
    local.set.mockClear()

    const result = await runtime.importBackupV2(
      createInspection(createSnapshot('ignored', savedAt), defaultSettings),
      { current, selection: select({ savedTabs: false, userSettings: false }) },
    )

    expect(result).not.toHaveProperty('autoDeletePaused')
    expect(local.set).not.toHaveBeenCalled()
  })

  it('取り込む設定が「自動削除しない」なら、設定を書く前の確認でも消えない', async () => {
    const { readState, replaceAll, runtime } = createFixture()
    await saveUserSettings(settingsWith('1day'))
    const current = await runtime.readImportCurrent()
    const replace = replaceAll.getMockImplementation()
    if (!replace) {
      throw new Error('The replacement adapter should be available.')
    }
    replaceAll.mockImplementationOnce(async (...args) => {
      const replaced = await replace(...args)
      // 保存一覧を置き換えた直後、設定を書く前に次の確認が来る。
      await checkAndRemoveExpiredTabs()
      return replaced
    })

    await runtime.importBackupV2(
      createInspection(createSnapshot('old', savedAt), settingsWith('never')),
      { current, selection: select({}) },
    )

    expect(await readState()).toMatchObject({ archived: 0, urls: URL_COUNT })
  })

  it('取り込み前の設定を読んだ確認が遅れて動いても、取り込んだ URL を消さない', async () => {
    const { local, readState, runtime } = createFixture()
    await saveUserSettings(settingsWith('30days'))
    const current = await runtime.readImportCurrent()
    const staleSettings = Promise.withResolvers<{
      userSettings: UserSettings
    }>()
    local.get.mockImplementationOnce(async () => staleSettings.promise)
    const delayedScan = checkAndRemoveExpiredTabs()

    await runtime.importBackupV2(
      createInspection(createSnapshot('old', savedAt), settingsWith('30days')),
      { current, selection: select({}) },
    )
    staleSettings.resolve({ userSettings: settingsWith('30days') })
    await delayedScan

    expect(await readState()).toMatchObject({ archived: 0, urls: URL_COUNT })
  })

  it.each([
    [
      'IMPORT_PREVIEW_STALE',
      Object.assign(new Error('conflict'), { code: 'REVISION_CONFLICT' }),
    ],
    ['PERSISTENCE_REPLACEMENT_FAILED', new Error('write failed')],
  ])(
    '置き換えが %s で失敗したら、止めた自動削除を元の期間へ戻す',
    async (code, failure) => {
      const { readState, replaceAll, runtime } = createFixture()
      await saveUserSettings(settingsWith('30days'))
      await replaceAll(createSnapshot('current', now, 2))
      const current = await runtime.readImportCurrent()
      replaceAll.mockRejectedValueOnce(failure)

      await expect(
        runtime.importBackupV2(
          createInspection(createSnapshot('old', savedAt), defaultSettings),
          { current, selection: select({ userSettings: false }) },
        ),
      ).rejects.toMatchObject({ code })

      expect(await period()).toBe('30days')
      expect(await readState()).toMatchObject({ savedAt: [now], urls: 2 })
    },
  )

  it('失敗までの間に利用者が選び直した期間は上書きしない', async () => {
    const { replaceAll, runtime } = createFixture()
    await saveUserSettings(settingsWith('30days'))
    const current = await runtime.readImportCurrent()
    replaceAll.mockImplementationOnce(async () => {
      await saveUserSettings(settingsWith('365days'))
      throw Object.assign(new Error('conflict'), { code: 'REVISION_CONFLICT' })
    })

    await expect(
      runtime.importBackupV2(
        createInspection(createSnapshot('old', savedAt), defaultSettings),
        { current, selection: select({ userSettings: false }) },
      ),
    ).rejects.toMatchObject({ code: 'IMPORT_PREVIEW_STALE' })

    expect(await period()).toBe('365days')
  })

  it.each([
    [
      'IMPORT_PREVIEW_STALE',
      Object.assign(new Error('conflict'), { code: 'REVISION_CONFLICT' }),
    ],
    ['PERSISTENCE_REPLACEMENT_FAILED', new Error('write failed')],
  ])(
    '%s で失敗しても、止めている間に利用者が選んだ「自動削除しない」を保つ',
    async (code, failure) => {
      const { replaceAll, runtime } = createFixture()
      await optionsActions.setAutoDeletePeriod('30days')
      const current = await runtime.readImportCurrent()
      replaceAll.mockImplementationOnce(async () => {
        expect(await period()).toBe('never')
        await optionsActions.setAutoDeletePeriod('never')
        throw failure
      })

      await expect(
        runtime.importBackupV2(
          createInspection(createSnapshot('old', savedAt), defaultSettings),
          { current, selection: select({ userSettings: false }) },
        ),
      ).rejects.toMatchObject({ code })

      expect(await period()).toBe('never')
    },
  )

  it('止めている間にほかの設定だけを変えたら、その変更を残して元の期間へ戻す', async () => {
    const { replaceAll, runtime } = createFixture()
    await optionsActions.setAutoDeletePeriod('30days')
    const current = await runtime.readImportCurrent()
    replaceAll.mockImplementationOnce(async () => {
      await optionsActions.setColor('custom', '#000000')
      throw Object.assign(new Error('conflict'), { code: 'REVISION_CONFLICT' })
    })

    await expect(
      runtime.importBackupV2(
        createInspection(createSnapshot('old', savedAt), defaultSettings),
        { current, selection: select({ userSettings: false }) },
      ),
    ).rejects.toMatchObject({ code: 'IMPORT_PREVIEW_STALE' })

    expect(await requireUserSettings()).toMatchObject({
      autoDeletePeriod: '30days',
      colors: { custom: '#000000' },
    })
  })

  it('自動削除を止められなければ、保存一覧を置き換えずに中止する', async () => {
    const { local, readState, replaceAll, runtime } = createFixture()
    await saveUserSettings(settingsWith('30days'))
    await replaceAll(createSnapshot('current', now, 2))
    const current = await runtime.readImportCurrent()
    local.set.mockRejectedValueOnce(new Error('storage failed'))

    await expect(
      runtime.importBackupV2(
        createInspection(createSnapshot('old', savedAt), defaultSettings),
        { current, selection: select({}) },
      ),
    ).rejects.toMatchObject({ code: 'SETTINGS_WRITE_FAILED' })

    expect(await readState()).toMatchObject({ savedAt: [now], urls: 2 })
  })

  it('期間を戻せなければ、復旧の失敗として伝える', async () => {
    const { local, replaceAll, runtime } = createFixture()
    await saveUserSettings(settingsWith('30days'))
    const current = await runtime.readImportCurrent()
    replaceAll.mockImplementationOnce(async () => {
      local.set.mockRejectedValueOnce(new Error('storage failed'))
      throw Object.assign(new Error('conflict'), { code: 'REVISION_CONFLICT' })
    })

    await expect(
      runtime.importBackupV2(
        createInspection(createSnapshot('old', savedAt), defaultSettings),
        { current, selection: select({ userSettings: false }) },
      ),
    ).rejects.toMatchObject({ code: 'RECOVERY_RESTORE_FAILED' })
  })
})

describe('取り込み前に示す期限切れの件数 (#1311)', () => {
  const count = (
    incoming: BackupSnapshot,
    settings: UserSettings,
    selection = select({}),
  ) =>
    countImmediatelyExpiringUrls(
      {
        current: BackupMapper.toBackupData(
          createSnapshot('current', now, 3),
          settingsWith('1day'),
        ),
        incoming: BackupMapper.toBackupData(incoming, settings),
        selection,
      },
      now,
    )
  const old = createSnapshot('old', now - 90 * DAY_MS)

  it('取り込み後に使う設定で数える', () => {
    expect(count(old, settingsWith('30days'))).toBe(URL_COUNT)
    expect(count(old, settingsWith('180days'))).toBe(0)
    expect(count(old, settingsWith('never'))).toBe(0)
    expect(
      count(old, settingsWith('never'), select({ userSettings: false })),
    ).toBe(URL_COUNT)
    expect(
      count(old, settingsWith('1hour'), select({ savedTabs: false })),
    ).toBe(0)
  })

  it('次の確認までに期限を迎える URL も数える', () => {
    const almostDue = createSnapshot('almost', now - DAY_MS + 30_000, 1)
    const notYetDue = createSnapshot('later', now - DAY_MS + 120_000, 1)
    expect(count(almostDue, settingsWith('1day'))).toBe(1)
    expect(count(notYetDue, settingsWith('1day'))).toBe(0)
  })

  it('保護したお気に入りと、プロジェクトだけの URL は数えない', () => {
    const favorite: BackupSnapshot = {
      ...old,
      savedTabs: {
        ...old.savedTabs,
        urls: old.savedTabs.urls.map((url, index) =>
          index === 0 ? { ...url, isFavorite: true } : url,
        ),
      },
    }
    expect(count(favorite, settingsWith('30days'))).toBe(URL_COUNT - 1)
    expect(
      count(favorite, {
        ...settingsWith('30days'),
        protectFavoriteFromAutoRemoval: false,
      }),
    ).toBe(URL_COUNT)
    const project: BackupSnapshot = {
      ...old,
      savedTabs: {
        ...old.savedTabs,
        collections: old.savedTabs.collections.map((collection) => ({
          ...collection,
          definition: {
            projectKeywords: {
              domainKeywords: [],
              titleKeywords: [],
              urlKeywords: [],
            },
            type: 'custom' as const,
          },
        })),
      },
    }
    expect(count(project, settingsWith('30days'))).toBe(0)
  })
})
