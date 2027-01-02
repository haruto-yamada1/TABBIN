import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BackupMapper, inspectBackupV2 } from '@/contexts/backup/public-api'
import {
  getPersistenceBootstrapRuntime,
  resetPersistenceBootstrapRuntimeForTesting,
} from '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { waitForIndexedDbTransaction } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbTransaction'
import { PERSISTENCE_STORE_NAMES } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/persistenceDatabaseSchema'
import {
  registerExpiredTabsAlarmListener,
  setupExpiredUrlRecoveryPurgeAlarm,
} from '@/lib/background/alarm-notification'
import { defaultSettings } from '@/lib/storage/settings'
import { createExamplePersistenceFixture } from '@/test/fixtures/persistenceBrowserFixtures'

import { resetBackgroundSavedTabsDataPlaneForTesting } from './backgroundSavedTabsDataPlane'
import {
  importBackupV2WithRecovery,
  listBackupRecoverySnapshots,
  resetOptionsBackupRecoveryRuntimeForTesting,
  restoreBackupRecoverySnapshot,
} from './optionsBackupRecovery'

vi.mock('wxt/browser', () => ({
  get browser() {
    return globalThis.chrome
  },
}))

const DAY_MS = 86_400_000
const IMPORTED_AT = Date.UTC(2027, 0, 1)
const PRIVATE_TITLE = '取り込み前だけにあった URL'

type AlarmListener = (alarm: {
  readonly name: string
  readonly periodInMinutes: number
}) => void

const stubBrowser = () => {
  const stored: Record<string, unknown> = { userSettings: defaultSettings }
  const alarmListeners: AlarmListener[] = []
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('navigator', {
    locks: {
      request: async (
        _name: string,
        _options: unknown,
        operation: () => Promise<unknown>,
      ) => operation(),
    },
    storage: {
      estimate: async () => ({ quota: 512 * 1024 * 1024, usage: 0 }),
    },
  })
  vi.stubGlobal('chrome', {
    alarms: {
      create: vi.fn(async () => undefined),
      get: vi.fn(async () => undefined),
      onAlarm: {
        addListener: (listener: AlarmListener) => {
          alarmListeners.push(listener)
        },
        hasListener: () => false,
      },
    },
    i18n: { getUILanguage: () => 'ja' },
    storage: {
      local: {
        get: async () => structuredClone(stored),
        set: async (values: Record<string, unknown>) => {
          Object.assign(stored, structuredClone(values))
        },
      },
      onChanged: { addListener: vi.fn(), hasListener: () => false },
    },
  })
  return {
    fireHourlyPurge: () => {
      for (const listener of alarmListeners) {
        listener({ name: 'purgeExpiredUrlRecovery', periodInMinutes: 60 })
      }
    },
  }
}

const createInspection = (title: string) => {
  const savedTabs = createExamplePersistenceFixture(1)
  return inspectBackupV2({
    appVersion: '2.0.0',
    data: BackupMapper.toBackupData(
      {
        analyticsViews: [],
        conversations: [],
        messages: [],
        revision: 0,
        savedTabs: {
          ...savedTabs,
          urls: savedTabs.urls.map((url) => ({ ...url, title })),
        },
      },
      defaultSettings,
    ),
    exportedAt: new Date(IMPORTED_AT).toISOString(),
    schemaVersion: 2,
  })
}

const readStoredSnapshots = async (): Promise<string> => {
  const database =
    await getPersistenceBootstrapRuntime().connectionManager.open()
  const transaction = database.transaction(
    PERSISTENCE_STORE_NAMES.recoverySnapshots,
    'readonly',
  )
  const request = transaction
    .objectStore(PERSISTENCE_STORE_NAMES.recoverySnapshots)
    .getAll()
  await waitForIndexedDbTransaction(transaction)
  return JSON.stringify(request.result)
}

const readTitles = async (): Promise<readonly (string | undefined)[]> => {
  const { connectionManager, operationGate } = getPersistenceBootstrapRuntime()
  const { savedTabs } = await new IndexedDbPersistenceSnapshotReader(
    connectionManager,
    operationGate,
  ).readVerifiedSavedTabsSnapshot()
  return savedTabs.urls.map(({ title }) => title)
}

const resetRuntimes = (): void => {
  resetOptionsBackupRecoveryRuntimeForTesting()
  resetBackgroundSavedTabsDataPlaneForTesting()
  resetPersistenceBootstrapRuntimeForTesting()
}

describe('取り込み前の控えの保持期限 (#1350)', () => {
  let browserStub: ReturnType<typeof stubBrowser>

  beforeEach(async () => {
    vi.useFakeTimers({ now: IMPORTED_AT, toFake: ['Date'] })
    browserStub = stubBrowser()
    resetRuntimes()
    vi.setSystemTime(IMPORTED_AT - DAY_MS)
    await importBackupV2WithRecovery(createInspection(PRIVATE_TITLE))
    vi.setSystemTime(IMPORTED_AT)
    await importBackupV2WithRecovery(createInspection('取り込み後の URL'))
  })

  afterEach(() => {
    resetRuntimes()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('期限を過ぎると、次の取り込みを待たずに1時間ごとの処理で端末から消える', async () => {
    registerExpiredTabsAlarmListener()
    vi.setSystemTime(IMPORTED_AT + 7 * DAY_MS)
    await expect(listBackupRecoverySnapshots()).resolves.toEqual([])
    await expect(readStoredSnapshots()).resolves.toContain(PRIVATE_TITLE)

    browserStub.fireHourlyPurge()

    await vi.waitFor(async () => {
      await expect(readStoredSnapshots()).resolves.toBe('[]')
    })
    await expect(readTitles()).resolves.toEqual(['取り込み後の URL'])
  })

  it('起動時の処理でも、期限を過ぎた控えが消える', async () => {
    vi.setSystemTime(IMPORTED_AT + 30 * DAY_MS)
    await expect(readStoredSnapshots()).resolves.toContain(PRIVATE_TITLE)

    await setupExpiredUrlRecoveryPurgeAlarm()

    await expect(readStoredSnapshots()).resolves.toBe('[]')
  })

  it('期限内の控えは定期処理の後も残り、取り込み前の状態へ復元できる', async () => {
    vi.setSystemTime(IMPORTED_AT + 7 * DAY_MS - 1)

    await setupExpiredUrlRecoveryPurgeAlarm()

    // 1日早く作った控えだけが期限を過ぎている。
    const snapshots: unknown = JSON.parse(await readStoredSnapshots())
    expect(snapshots).toHaveLength(1)
    const [latest] = await listBackupRecoverySnapshots()
    if (!latest) {
      throw new Error('期限内の控えが必要です。')
    }
    await restoreBackupRecoverySnapshot(latest.id)
    await expect(readTitles()).resolves.toEqual([PRIVATE_TITLE])
  })
})
