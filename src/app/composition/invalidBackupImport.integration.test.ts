import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createIndexedDbAiConversationHistoryDataPlane } from '@/contexts/ai-chat/infrastructure/IndexedDbConversationHistoryRepository'
import {
  ALL_BACKUP_IMPORT_SECTIONS,
  createExportBackupV2UseCase,
  createImportBackupV2UseCase,
  createPreImportRecoverySnapshotService,
  inspectBackupV2,
} from '@/contexts/backup/public-api'
import { createReadyPersistenceOperationGateStub } from '@/contexts/saved-tabs/application/testing/PersistenceOperationGateStub'
import { HOSTLESS_DOMAIN_NAME } from '@/contexts/saved-tabs/domain/value-objects/DomainName'
import { createIndexedDbSavedTabsUseCases } from '@/contexts/saved-tabs/infrastructure/composition/createIndexedDbSavedTabsUseCases'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceRecoverySnapshotRepository } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceRecoverySnapshotRepository'
import { IndexedDbPersistenceReplacementAdapter } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceReplacementAdapter'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import type { UserSettings } from '@/contexts/settings/public-api'
import {
  defaultSettings,
  normalizeUserSettingsForStorage,
  readAutoDeletePeriodChoiceId,
  requireUserSettings,
  saveUserSettings,
} from '@/lib/storage/settings'
import {
  createCustomCollectionFixture,
  createDomainCollectionFixture,
  createMembershipFixture,
  createUrlFixture,
} from '@/test/fixtures/persistenceBrowserFixtures'

import {
  getOptionsBackupRecoveryRuntime,
  resetOptionsBackupRecoveryRuntimeForTesting,
} from './optionsBackupRecovery'

const createBackup = (label = 'imported') => ({
  appVersion: '2.0.20',
  data: {
    analyticsViews: [],
    conversations: [
      {
        id: 'chat',
        updatedAt: 1,
        value: { createdAt: 1, messageIds: ['message'], title: label },
      },
    ],
    messages: [
      {
        conversationId: 'chat',
        createdAt: 1,
        id: 'message',
        value: { content: 'こんにちは', id: 'message', role: 'user' },
      },
    ],
    savedTabs: {
      categories: [
        {
          collectionId: 'domain',
          createdAt: 1,
          id: 'category',
          keywords: [],
          name: '資料',
          sortOrder: 0,
          updatedAt: 1,
        },
      ],
      collections: [
        {
          ...createDomainCollectionFixture('domain', 'example.com', 1),
          groupId: 'group',
        },
        createCustomCollectionFixture('project', '調査', 1),
      ],
      groups: [
        { createdAt: 1, id: 'group', name: '仕事', sortOrder: 0, updatedAt: 1 },
      ],
      memberships: [
        createMembershipFixture('domain', 'url', 1),
        createMembershipFixture('project', 'url', 1),
      ],
      urls: [createUrlFixture('url', 'https://example.com/page', label, 1)],
    },
    userSettings: defaultSettings,
  },
  exportedAt: '2026-12-31T00:00:00.000Z',
  schemaVersion: 2 as const,
})

type Backup = ReturnType<typeof createBackup>

/** 生成した正しいバックアップの、1か所だけを書き換える。 */
const createBackupWith = (path: string, value: unknown): Backup => {
  const backup = createBackup()
  const keys = path.split('.')
  const last = keys.pop() ?? ''
  const parent = keys.reduce<object>((current, key) => {
    const next: unknown = Reflect.get(current, key)
    if (typeof next !== 'object' || next === null) {
      throw new Error(`Missing fixture path: ${path}`)
    }
    return next
  }, backup.data)
  Reflect.set(parent, last, value)
  return backup
}

const createRuntime = () => {
  let storedSettings: unknown
  vi.stubGlobal('chrome', {
    i18n: { getUILanguage: () => 'ja' },
    storage: {
      local: {
        get: async () => ({ userSettings: structuredClone(storedSettings) }),
        set: async ({ userSettings }: { userSettings: UserSettings }) => {
          storedSettings = structuredClone(userSettings)
        },
      },
    },
  })
  const connectionManager = new IndexedDbConnectionManager({
    indexedDb: new IDBFactory(),
  })
  const operationGate = createReadyPersistenceOperationGateStub()
  const snapshotReader = new IndexedDbPersistenceSnapshotReader(
    connectionManager,
    operationGate,
  )
  const replacement = new IndexedDbPersistenceReplacementAdapter(
    connectionManager,
    operationGate,
  )
  let nextId = 0
  const runtime = getOptionsBackupRecoveryRuntime({
    changePort: { publish: async () => undefined, subscribe: () => () => {} },
    clock: { now: () => 1_000 },
    createConnectionManager: () => connectionManager,
    createImportUseCase: createImportBackupV2UseCase,
    createRecoveryRepository: () =>
      new IndexedDbPersistenceRecoverySnapshotRepository(
        connectionManager,
        operationGate,
      ),
    createRecoveryService: createPreImportRecoverySnapshotService,
    createReplacement: () => replacement,
    createSnapshotReader: () => snapshotReader,
    estimateStorage: async () => ({ quota: 1024 ** 3, usage: 0 }),
    getBootstrap: () => ({ ready: async () => undefined }),
    getOperationGate: () => operationGate,
    idGenerator: { generate: () => `id-${++nextId}` },
    normalizeUserSettings: normalizeUserSettingsForStorage,
    readAutoDeletePeriodChoiceId,
    readUserSettings: requireUserSettings,
    writeUserSettings: saveUserSettings,
  })
  const useCases = createIndexedDbSavedTabsUseCases({
    connectionManager,
    operationGate,
  })
  const conversationHistory = createIndexedDbAiConversationHistoryDataPlane({
    isRevisionConflict: () => false,
    reader: snapshotReader,
    selectionStorage: { get: async () => ({}), set: async () => undefined },
    unitOfWork: { commit: async () => undefined },
  })
  /** 保存タブ・プロジェクト・AI チャットの各画面が使う読み込みをすべて通す。 */
  const readScreens = async () => {
    const page = await useCases.getSavedTabsPageData()
    const found = await useCases.findUrlRecordByUrl({
      url: 'https://example.com/page',
    })
    const projects = await useCases.getCustomProjects()
    const { conversations } = await conversationHistory.read()
    return {
      conversations: conversations.length,
      domains: page.tabGroups.map(
        ({ collection }) => collection.definition.domain,
      ),
      foundUrl: found !== null,
      projects: projects.map(({ name }) => name),
    }
  }
  const exportBackup = createExportBackupV2UseCase({
    getAppVersion: () => '2.0.20',
    now: () => new Date(1_000),
    readUserSettings: requireUserSettings,
    snapshotReader,
  })
  return { exportBackup, readScreens, replacement, runtime, snapshotReader }
}

const healthyScreens = {
  conversations: 1,
  domains: ['example.com'],
  foundUrl: true,
  projects: ['調査'],
}

const INVALID_RECORDS: readonly (readonly [string, string, unknown])[] = [
  ['https:// のない URL', 'savedTabs.urls.0.url', 'example.com/page'],
  [
    'https:// のない照合用 URL',
    'savedTabs.urls.0.normalizedUrl',
    'example.com/page',
  ],
  [
    'https:// の付いたドメイン',
    'savedTabs.collections.0.definition.domain',
    'https://example.com',
  ],
  ['空のドメイン一覧名', 'savedTabs.collections.0.name', ''],
  ['長すぎるプロジェクト名', 'savedTabs.collections.1.name', 'a'.repeat(201)],
  ['空の親カテゴリ名', 'savedTabs.groups.0.name', ''],
  ['空の子カテゴリ名', 'savedTabs.categories.0.name', ' '],
  ['作成日時のない会話', 'conversations.0.value', { title: 'チャット' }],
  ['オブジェクトではない会話', 'conversations.0.value', 'チャット'],
  ['存在しないメッセージの参照', 'conversations.0.value.messageIds', ['none']],
  ['役割のないメッセージ', 'messages.0.value.role', null],
  [
    '配列ではないメッセージの順序',
    'conversations.0.value.messageIds',
    'message',
  ],
  ['文字列ではないメッセージの順序', 'conversations.0.value.messageIds', [1]],
  ['属する会話のないメッセージ', 'conversations', []],
]

describe('読み込めない記録を含むバックアップの取り込み (#1351)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    resetOptionsBackupRecoveryRuntimeForTesting()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it.each(INVALID_RECORDS)(
    '%s は、ファイルの確認で止める',
    (_label, path, value) => {
      const backup = createBackupWith(path, value)

      expect(() => inspectBackupV2(JSON.stringify(backup))).toThrow(
        expect.objectContaining({ code: 'INVALID_SCHEMA' }),
      )
    },
  )

  it.each(INVALID_RECORDS)(
    '%s は、確認を通らずに渡されても書き込む前に止め、手元のデータを変えない',
    async (_label, path, value) => {
      const { readScreens, replacement, runtime, snapshotReader } =
        createRuntime()
      await saveUserSettings(defaultSettings)
      await replacement.replaceAll(createBackup('手元').data)
      const before = await snapshotReader.readConsistentSnapshot()
      const inspection = inspectBackupV2(createBackup())
      const { data } = createBackupWith(path, value)

      await expect(
        runtime.importBackupV2({ ...inspection, data }),
      ).rejects.toMatchObject({ code: 'INVALID_BACKUP' })

      expect(await snapshotReader.readConsistentSnapshot()).toStrictEqual(
        before,
      )
      expect(await runtime.listRecoverySnapshots()).toEqual([])
      expect(await readScreens()).toEqual(healthyScreens)
    },
  )

  it('正しいバックアップは取り込め、すべての画面で読み込める', async () => {
    const { exportBackup, readScreens, runtime } = createRuntime()
    await saveUserSettings(defaultSettings)

    await runtime.importBackupV2(inspectBackupV2(createBackup()))

    expect(await readScreens()).toEqual(healthyScreens)
    const { envelope } = await exportBackup()
    await runtime.importBackupV2(inspectBackupV2(JSON.stringify(envelope)))
    expect(await readScreens()).toEqual(healthyScreens)
  })

  it('順序の記録がない以前の会話も取り込める', async () => {
    const { readScreens, runtime } = createRuntime()
    await saveUserSettings(defaultSettings)

    await runtime.importBackupV2(
      inspectBackupV2(
        createBackupWith('conversations.0.value', {
          createdAt: 1,
          title: '以前の会話',
        }),
      ),
    )

    expect(await readScreens()).toEqual(healthyScreens)
  })

  it.each(['', 'ドメインなし'])(
    '#1269 で保存された空ドメイン（名前「%s」）は取り込め、すべての画面で読み込める',
    async (name) => {
      const { readScreens, runtime } = createRuntime()
      await saveUserSettings(defaultSettings)
      const backup = createBackupWith(
        'savedTabs.collections.0.definition.domain',
        '',
      )
      Object.assign(backup.data.savedTabs.collections[0] ?? {}, { name })

      await runtime.importBackupV2(inspectBackupV2(JSON.stringify(backup)))

      expect(await readScreens()).toEqual({
        ...healthyScreens,
        domains: [HOSTLESS_DOMAIN_NAME],
      })
    },
  )

  it('手元のデータがすでに読み込めなくても、控えを作って正しいバックアップで直せる', async () => {
    const { readScreens, replacement, runtime } = createRuntime()
    await saveUserSettings(defaultSettings)
    await replacement.replaceAll(
      createBackupWith('conversations.0.value', { title: '壊れた会話' }).data,
    )
    await expect(readScreens()).rejects.toThrow('conversation')

    await runtime.importBackupV2(inspectBackupV2(createBackup()), {
      current: await runtime.readImportCurrent(),
      selection: { ...ALL_BACKUP_IMPORT_SECTIONS, savedTabs: false },
    })

    expect(await runtime.listRecoverySnapshots()).toHaveLength(1)
    expect(await readScreens()).toEqual(healthyScreens)
  })
})
