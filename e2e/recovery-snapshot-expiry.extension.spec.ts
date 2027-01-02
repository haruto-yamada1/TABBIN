import {
  createBaseSeed,
  expect,
  getExtensionUrl,
  seedStorage,
  test,
  waitForPersistenceV2Ready,
} from './helpers/extension'
import { currentWorker, stopWorker } from './helpers/worker-lifecycle'

const DAY_MS = 86_400_000
const PURGE_ALARM = 'purgeExpiredUrlRecovery'

/** Runs in the browser: writes the given snapshots, then returns the stored IDs. */
const accessRecoverySnapshots = async (
  records: readonly { readonly expiresAt: number; readonly id: string }[],
): Promise<IDBValidKey[]> => {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('tabbin-persistence-v2')
    request.addEventListener('success', () => resolve(request.result))
    request.addEventListener('error', () =>
      reject(request.error ?? new Error('Failed to open persistence v2.')),
    )
  })
  try {
    const store = database
      .transaction('recoverySnapshots', 'readwrite')
      .objectStore('recoverySnapshots')
    for (const record of records) {
      store.put(record)
    }
    const request = store.getAllKeys()
    return await new Promise((resolve, reject) => {
      request.addEventListener('success', () => resolve(request.result))
      request.addEventListener('error', () =>
        reject(request.error ?? new Error('Failed to read snapshots.')),
      )
    })
  } finally {
    database.close()
  }
}

test('the hourly alarm wakes a stopped worker and erases only expired pre-import snapshots', async ({
  extensionContext,
  extensionId,
  page,
  serviceWorker,
}) => {
  await seedStorage(serviceWorker, createBaseSeed())
  await waitForPersistenceV2Ready(serviceWorker)
  // An inert document: neither app scripts nor messages may wake the worker.
  await page.goto(getExtensionUrl(extensionId, 'icon/128.png'))
  const readPurgePeriod = async () =>
    page.evaluate(
      async (name) => (await chrome.alarms.get(name))?.periodInMinutes,
      PURGE_ALARM,
    )
  await expect.poll(readPurgePeriod).toBe(60)
  await serviceWorker.evaluate(async (name) => {
    await chrome.alarms.clear(name)
    Object.assign(globalThis, { __tabbinWorkerLifetimeMarker: 'before-stop' })
  }, PURGE_ALARM)
  const cdp = await stopWorker(extensionContext, page, serviceWorker)
  try {
    const now = Date.now()
    const createSnapshot = (id: string, createdAt: number) => ({
      backupSchemaVersion: 2,
      createdAt,
      data: {},
      expiresAt: createdAt + 7 * DAY_MS,
      id,
      serializedBytes: 2,
      sourceRevision: 0,
    })
    expect(
      await page.evaluate(accessRecoverySnapshots, [
        createSnapshot('available', now - 6 * DAY_MS),
        createSnapshot('expired', now - 8 * DAY_MS),
      ]),
    ).toEqual(['available', 'expired'])

    await page.evaluate(async (name) => {
      await chrome.alarms.create(name, { when: Date.now() + 1_000 })
    }, PURGE_ALARM)

    await expect
      .poll(async () => page.evaluate(accessRecoverySnapshots, []), {
        timeout: 15_000,
      })
      .toEqual(['available'])
    await currentWorker(extensionContext, serviceWorker.url())
    await expect.poll(readPurgePeriod).toBe(60)
  } finally {
    await cdp.detach()
  }
})
