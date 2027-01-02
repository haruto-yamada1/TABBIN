import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ALL_BACKUP_IMPORT_SECTIONS,
  createExportBackupV2UseCase,
  createImportBackupV2UseCase,
  createPreImportRecoverySnapshotService,
  inspectBackupV2,
} from '@/contexts/backup/public-api'
import type { PersistenceLogicalSnapshot } from '@/contexts/saved-tabs/application/ports/PersistenceV2SnapshotReaderPort'
import { createReadyPersistenceOperationGateStub } from '@/contexts/saved-tabs/application/testing/PersistenceOperationGateStub'
import { createHealthyPersistenceV2Snapshot } from '@/contexts/saved-tabs/domain/testing/persistenceV2IntegrityFixtures'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceRecoverySnapshotRepository } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceRecoverySnapshotRepository'
import { IndexedDbPersistenceReplacementAdapter } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceReplacementAdapter'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import type { UserSettings } from '@/contexts/settings/public-api'
import { BACKUP_RESOURCE_LIMITS } from '@/lib/persistence/backupResourcePolicy'
import {
  defaultSettings,
  normalizeUserSettingsForStorage,
  readAutoDeletePeriodChoiceId,
  requireUserSettings,
  saveUserSettings,
} from '@/lib/storage/settings'

import {
  getOptionsBackupRecoveryRuntime,
  resetOptionsBackupRecoveryRuntimeForTesting,
} from './optionsBackupRecovery'

const LONG_URL = `https://alpha.test/?q=${'a'.repeat(BACKUP_RESOURCE_LIMITS.maxUrlBytes)}`

const createRuntime = () => {
  let storedSettings: unknown
  vi.stubGlobal('chrome', {
    i18n: { getUILanguage: () => 'en' },
    storage: {
      local: {
        get: async () => ({ userSettings: structuredClone(storedSettings) }),
        set: async ({ userSettings }: { userSettings: UserSettings }) => {
          storedSettings = structuredClone(userSettings)
        },
      },
    },
  })
  const manager = new IndexedDbConnectionManager({
    indexedDb: new IDBFactory(),
  })
  const gate = createReadyPersistenceOperationGateStub()
  const snapshotReader = new IndexedDbPersistenceSnapshotReader(manager, gate)
  const replacement = new IndexedDbPersistenceReplacementAdapter(manager, gate)
  let nextId = 0
  const runtime = getOptionsBackupRecoveryRuntime({
    changePort: { publish: async () => undefined, subscribe: () => () => {} },
    clock: { now: () => 1_000 },
    createConnectionManager: () => manager,
    createImportUseCase: createImportBackupV2UseCase,
    createRecoveryRepository: () =>
      new IndexedDbPersistenceRecoverySnapshotRepository(manager, gate),
    createRecoveryService: createPreImportRecoverySnapshotService,
    createReplacement: () => replacement,
    createSnapshotReader: () => snapshotReader,
    estimateStorage: async () => ({ quota: 1024 ** 3, usage: 0 }),
    getBootstrap: () => ({ ready: async () => undefined }),
    getOperationGate: () => gate,
    idGenerator: { generate: () => `id-${++nextId}` },
    normalizeUserSettings: normalizeUserSettingsForStorage,
    readAutoDeletePeriodChoiceId,
    readUserSettings: requireUserSettings,
    writeUserSettings: saveUserSettings,
  })
  const exportBackup = createExportBackupV2UseCase({
    getAppVersion: () => '2.0.20',
    now: () => new Date(1_000),
    readUserSettings: requireUserSettings,
    snapshotReader,
  })
  return { exportBackup, replacement, runtime, snapshotReader }
}

/** 1件だけ上限を超える URL を持つ、手元のデータ。 */
const createOversizedSnapshot = (): PersistenceLogicalSnapshot => {
  const savedTabs = createHealthyPersistenceV2Snapshot()
  const [alpha, beta] = savedTabs.urls
  return {
    analyticsViews: [],
    conversations: [],
    messages: [],
    revision: 0,
    savedTabs: {
      ...savedTabs,
      urls: [{ ...alpha, normalizedUrl: LONG_URL, url: LONG_URL }, beta],
    },
  }
}

const createHealthyBackup = () => {
  const savedTabs = createHealthyPersistenceV2Snapshot()
  return inspectBackupV2({
    appVersion: '2.0.20',
    data: {
      analyticsViews: [],
      conversations: [
        {
          id: 'conversation',
          updatedAt: 1,
          value: { createdAt: 1, title: 'Imported' },
        },
      ],
      messages: [],
      savedTabs: {
        ...savedTabs,
        urls: savedTabs.urls.map((url) => ({ ...url, title: 'Imported' })),
      },
      userSettings: defaultSettings,
    },
    exportedAt: '2026-12-31T00:00:00.000Z',
    schemaVersion: 2,
  })
}

describe('上限を超える URL が手元にある場合のバックアップ (#1312)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    resetOptionsBackupRecoveryRuntimeForTesting()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('正常なバックアップを取り込め、控えから長い URL も元に戻せる', async () => {
    const { replacement, runtime, snapshotReader } = createRuntime()
    await saveUserSettings(defaultSettings)
    await replacement.replaceAll(createOversizedSnapshot())
    const before = await snapshotReader.readConsistentSnapshot()

    await runtime.importBackupV2(createHealthyBackup(), {
      current: await runtime.readImportCurrent(),
      selection: ALL_BACKUP_IMPORT_SECTIONS,
    })

    const imported = await snapshotReader.readConsistentSnapshot()
    expect(imported.savedTabs.urls.map(({ title }) => title)).toEqual([
      'Imported',
      'Imported',
    ])

    const [recovery] = await runtime.listRecoverySnapshots()
    await runtime.restoreRecoverySnapshot(recovery?.id ?? '')
    const restored = await snapshotReader.readConsistentSnapshot()
    expect(restored.savedTabs).toStrictEqual(before.savedTabs)
  })

  it('保存タブを選ばない取り込みでは、長い URL をそのまま残す', async () => {
    const { replacement, runtime, snapshotReader } = createRuntime()
    await saveUserSettings(defaultSettings)
    await replacement.replaceAll(createOversizedSnapshot())
    const before = await snapshotReader.readConsistentSnapshot()

    await runtime.importBackupV2(createHealthyBackup(), {
      current: await runtime.readImportCurrent(),
      selection: { ...ALL_BACKUP_IMPORT_SECTIONS, savedTabs: false },
    })

    const after = await snapshotReader.readConsistentSnapshot()
    expect(after.savedTabs).toStrictEqual(before.savedTabs)
    expect(after.conversations.map(({ id }) => id)).toEqual(['conversation'])
  })

  it('添付の合計が上限を超えるチャットがあっても、控えを作って取り込み、元に戻せる', async () => {
    const { exportBackup, replacement, runtime, snapshotReader } =
      createRuntime()
    const { maxAttachmentAggregateBytes, maxAttachmentBytes } =
      BACKUP_RESOURCE_LIMITS
    const content = 'a'.repeat(maxAttachmentBytes)
    const count = maxAttachmentAggregateBytes / maxAttachmentBytes + 1
    await saveUserSettings(defaultSettings)
    await replacement.replaceAll({
      analyticsViews: [],
      conversations: [{ id: 'chat', updatedAt: 1, value: { title: 'chat' } }],
      messages: Array.from({ length: count }, (_, index) => ({
        conversationId: 'chat',
        createdAt: index,
        id: `message-${index}`,
        value: {
          attachments: [
            {
              content,
              filename: `${index}.txt`,
              kind: 'text',
              mediaType: 'text/plain',
            },
          ],
          content: '',
        },
      })),
      savedTabs: createHealthyPersistenceV2Snapshot(),
    })

    const { envelope, omissions } = await exportBackup()
    expect(envelope.data.messages).toHaveLength(count)
    expect(omissions).toMatchObject([
      { label: '0.txt', reason: 'attachmentTotal' },
    ])

    await runtime.importBackupV2(createHealthyBackup())
    const imported = await snapshotReader.readConsistentSnapshot()
    expect(imported.messages).toEqual([])
    const [recovery] = await runtime.listRecoverySnapshots()
    await runtime.restoreRecoverySnapshot(recovery?.id ?? '')
    const restored = await snapshotReader.readConsistentSnapshot()
    expect(restored.messages).toHaveLength(count)
    expect(JSON.stringify(restored.messages[0]?.value)).toContain(content)
  })

  it('長い URL だけを除いて書き出し、そのファイルを取り込める', async () => {
    const { exportBackup, replacement, runtime, snapshotReader } =
      createRuntime()
    await saveUserSettings(defaultSettings)
    await replacement.replaceAll(createOversizedSnapshot())

    const { envelope, omissions } = await exportBackup()

    expect(envelope.data.savedTabs.urls.map(({ id }) => id)).toEqual([
      'url-beta',
    ])
    expect(omissions).toMatchObject([{ id: 'url-alpha', reason: 'url' }])
    await runtime.importBackupV2(inspectBackupV2(JSON.stringify(envelope)))
    const imported = await snapshotReader.readConsistentSnapshot()
    expect(imported.savedTabs).toStrictEqual(envelope.data.savedTabs)
  })
})
