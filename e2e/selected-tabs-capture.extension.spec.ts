import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import type { Worker } from '@playwright/test'

import { BackupEnvelopeV2Schema } from '@/features/options/lib/import-export/v2/BackupV2Schema'

import { exportFullBackup } from './helpers/backup-export'
import {
  createBaseSeed,
  expect,
  getExtensionUrl,
  readPersistenceV2SavedTabsSnapshot,
  seedStorage,
  test,
  waitForPersistenceV2Ready,
} from './helpers/extension'
import { currentWorker, stopWorker } from './helpers/worker-lifecycle'

const origin = 'https://selected-capture.example.test'
const sortedUrls = (urls: (string | undefined)[]) =>
  urls.toSorted((left, right) => (left ?? '').localeCompare(right ?? ''))

const readFixtureTabs = async (worker: Worker) =>
  worker.evaluate(
    async (baseUrl) =>
      (await chrome.tabs.query({}))
        .filter(({ url }) => url?.startsWith(`${baseUrl}/`))
        .map(({ id, url, windowId }) => ({ id, url, windowId }))
        .toSorted((left, right) =>
          (left.url ?? '').localeCompare(right.url ?? ''),
        ),
    origin,
  )

const dispatchSelectedCapture = async (
  worker: Worker,
  selectedUrls: string[],
  menuItemId: 'saveSelectedTabsOnly' | 'saveSelectedTabs',
) =>
  worker.evaluate(
    async ({ urls, menuId }) => {
      const tabs = await chrome.tabs.query({})
      const selected = urls.map((url) => {
        const tab = tabs.find((candidate) => candidate.url === url)
        if (!tab) {
          throw new Error('Selected fixture tab is unavailable')
        }
        return tab
      })
      const [active] = selected
      if (
        !active ||
        selected.some(({ windowId }) => windowId !== active.windowId)
      ) {
        throw new Error('Selected fixture tabs are in different windows')
      }
      await chrome.tabs.highlight({
        tabs: selected.map(({ index }) => index),
        windowId: active.windowId,
      })
      const highlighted = await chrome.tabs.query({
        highlighted: true,
        windowId: active.windowId,
      })
      const clickedTab = highlighted.find(({ id }) => id === active.id)
      if (!clickedTab) {
        throw new Error('Active fixture tab is no longer highlighted')
      }
      // Playwright cannot click native toolbar menus. Dispatch the Chromium
      // extension event to the real listener with the tab that owns the menu.
      const event = chrome.contextMenus.onClicked as unknown as {
        dispatch?: (
          info: chrome.contextMenus.OnClickData,
          tab: chrome.tabs.Tab,
        ) => void
      }
      if (!event.dispatch) {
        throw new Error('Context menu event dispatch is unavailable')
      }
      event.dispatch({ editable: false, menuItemId: menuId }, clickedTab)
      return highlighted.map(({ url }) => url)
    },
    { urls: selectedUrls, menuId: menuItemId },
  )

test('captures only highlighted tabs and persists them in both views and Backup V2', async ({
  extensionContext,
  extensionId,
  page,
  serviceWorker,
}) => {
  const keptUrl = `${origin}/kept`
  const resavedUrl = `${origin}/resaved`
  const closedUrl = `${origin}/closed`
  const foreignUrl = `${origin}/foreign`
  await extensionContext.route(`${origin}/**`, async (route) => {
    const { pathname } = new URL(route.request().url())
    await route.fulfill({
      body: `<!doctype html><title>Selected capture ${pathname.slice(1)}</title>`,
      contentType: 'text/html',
    })
  })
  await seedStorage(serviceWorker, createBaseSeed())
  await waitForPersistenceV2Ready(serviceWorker)
  await Promise.all(
    [keptUrl, resavedUrl, closedUrl].map(async (url) => {
      const tab = await extensionContext.newPage()
      await tab.goto(url)
    }),
  )

  const foreignWindowId = await serviceWorker.evaluate(async (url) => {
    const window = await chrome.windows.create({ url })
    return window?.id
  }, foreignUrl)
  assert.ok(foreignWindowId !== undefined)
  await expect
    .poll(async () =>
      serviceWorker.evaluate(
        async (windowId) =>
          (await chrome.tabs.query({ highlighted: true, windowId })).map(
            ({ url }) => url,
          ),
        foreignWindowId,
      ),
    )
    .toEqual([foreignUrl])
  const before = await readFixtureTabs(serviceWorker)
  expect(before.map(({ url }) => url)).toEqual(
    sortedUrls([keptUrl, resavedUrl, closedUrl, foreignUrl]),
  )

  expect(
    sortedUrls(
      await dispatchSelectedCapture(
        serviceWorker,
        [keptUrl, resavedUrl],
        'saveSelectedTabsOnly',
      ),
    ),
  ).toEqual(sortedUrls([keptUrl, resavedUrl]))
  const savedUrls = async () =>
    sortedUrls(
      (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).urls.map(
        ({ url }) => url,
      ),
    )
  await expect.poll(savedUrls).toEqual(sortedUrls([keptUrl, resavedUrl]))
  expect(await readFixtureTabs(serviceWorker)).toEqual(before)

  expect(
    sortedUrls(
      await dispatchSelectedCapture(
        serviceWorker,
        [resavedUrl, closedUrl],
        'saveSelectedTabs',
      ),
    ),
  ).toEqual(sortedUrls([resavedUrl, closedUrl]))
  await expect
    .poll(async () => readFixtureTabs(serviceWorker))
    .toEqual(before.filter(({ url }) => url === keptUrl || url === foreignUrl))
  const expectedUrls = sortedUrls([keptUrl, resavedUrl, closedUrl])
  expect(await savedUrls()).toEqual(expectedUrls)
  const committed = await readPersistenceV2SavedTabsSnapshot(serviceWorker)

  await page.goto(
    getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=domain'),
  )
  await serviceWorker.evaluate(() => {
    Object.assign(globalThis, { __tabbinWorkerLifetimeMarker: 'before-stop' })
  })
  const cdp = await stopWorker(extensionContext, page, serviceWorker)
  try {
    expect(
      await page.evaluate(async () =>
        chrome.runtime.sendMessage({ action: 'getAlarmStatus' }),
      ),
    ).toMatchObject({ exists: expect.any(Boolean) })
    const restarted = await currentWorker(extensionContext, serviceWorker.url())
    expect(await readPersistenceV2SavedTabsSnapshot(restarted)).toEqual(
      committed,
    )
  } finally {
    await cdp.detach()
  }

  await page.reload()
  const capturedLinks = ['closed', 'kept', 'resaved'].map((name) =>
    page.getByRole('link', { name: `Selected capture ${name}`, exact: true }),
  )
  await Promise.all(
    capturedLinks.map(async (link) => expect(link).toBeVisible()),
  )
  await page.getByRole('combobox', { name: 'Switch view mode' }).click()
  await page.getByRole('option', { name: 'Custom mode', exact: true }).click()
  await Promise.all(
    capturedLinks.map(async (link) => expect(link).toBeVisible()),
  )
  await expect(
    page.getByRole('link', { name: 'Selected capture foreign', exact: true }),
  ).toHaveCount(0)

  await page.goto(getExtensionUrl(extensionId, 'app.html#/options'))
  const download = page.waitForEvent('download')
  await exportFullBackup(page)
  const path = await (await download).path()
  assert.ok(path)
  const backup = BackupEnvelopeV2Schema.parse(
    JSON.parse(await readFile(path, 'utf8')),
  )
  expect(sortedUrls(backup.data.savedTabs.urls.map(({ url }) => url))).toEqual(
    expectedUrls,
  )
})
