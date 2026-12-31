import assert from 'node:assert/strict'

import { AxeBuilder } from '@axe-core/playwright'
import type { BrowserContext, Worker } from '@playwright/test'

import {
  createBaseSeed,
  defaultUserSettings,
  expect,
  readPersistenceV2SavedTabsSnapshot,
  seedStorage,
  test,
  triggerToolbarAction,
  waitForPersistenceV2Ready,
} from './helpers/extension'
import { currentWorker, stopWorker } from './helpers/worker-lifecycle'

const origin = 'https://capture-preview.example.test'
const fixtureUrl = (name: string) => `${origin}/${name}`

const allowFixturePages = async (context: BrowserContext) =>
  context.route(`${origin}/**`, async (route) => {
    const name = new URL(route.request().url()).pathname.slice(1)
    await route.fulfill({
      body: `<!doctype html><title>Tab ${name}</title>`,
      contentType: 'text/html',
    })
  })

const openFixture = async (context: BrowserContext, name: string) => {
  const page = await context.newPage()
  await page.goto(fixtureUrl(name))
  return page
}

const savedUrls = async (worker: Worker) =>
  (await readPersistenceV2SavedTabsSnapshot(worker)).urls
    .map(({ url }) => url)
    .toSorted((a, b) => a.localeCompare(b))

const openPreviewPage = async (context: BrowserContext) => {
  const findPreview = () =>
    context.pages().find((page) => page.url().endsWith('/capture-preview.html'))
  await expect.poll(() => Boolean(findPreview())).toBe(true)
  const page = findPreview()
  assert.ok(page)
  return page
}

const requestMenuPreview = async (
  worker: Worker,
  sourceUrl: string,
  menuId: 'saveAllTabs' | 'saveAllWindowsTabs',
) =>
  worker.evaluate(
    async ({ url, menuItemId }) => {
      const [tab] = await chrome.tabs.query({ url })
      const event = chrome.contextMenus.onClicked as unknown as {
        dispatch?: (
          info: chrome.contextMenus.OnClickData,
          tab: chrome.tabs.Tab,
        ) => void
      }
      if (!tab || !event.dispatch) {
        throw new Error('Cannot dispatch the native context menu event')
      }
      event.dispatch({ editable: false, menuItemId }, tab)
    },
    { url: sourceUrl, menuItemId: menuId },
  )

test.beforeEach(async ({ extensionContext, serviceWorker }) => {
  await allowFixturePages(extensionContext)
  await seedStorage(
    serviceWorker,
    createBaseSeed({
      userSettings: {
        ...defaultUserSettings,
        language: 'en',
        clickBehavior: 'saveWindowTabs',
        excludePatterns: [...defaultUserSettings.excludePatterns, '/excluded'],
      },
    }),
  )
  await waitForPersistenceV2Ready(serviceWorker)
})

test('bulk toolbar preview supports keyboard cancel, focus containment and accessibility on narrow screens', async ({
  extensionContext,
  extensionId,
  serviceWorker,
}, testInfo) => {
  const source = await openFixture(extensionContext, 'source')
  const pinned = await openFixture(extensionContext, 'pinned')
  const excluded = await openFixture(extensionContext, 'excluded')
  await Promise.all(
    Array.from({ length: 8 }, async (_, index) =>
      openFixture(extensionContext, `background-${index + 1}`),
    ),
  )
  await serviceWorker.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url })
    if (tab?.id === undefined) {
      throw new Error('Pinned fixture tab unavailable')
    }
    await chrome.tabs.update(tab.id, { pinned: true })
  }, pinned.url())

  const readSettings = async () =>
    serviceWorker.evaluate(async () => chrome.storage.local.get('userSettings'))
  const beforeSettings = await readSettings()
  await triggerToolbarAction(extensionContext, source, extensionId)
  const preview = await openPreviewPage(extensionContext)
  const dialog = preview.getByRole('dialog', {
    name: 'Review tabs before saving',
  })
  const cancel = dialog.getByRole('button', { name: 'Cancel' })
  const saveOnly = dialog.getByRole('button', { name: 'Save only' })
  const saveAndClose = dialog.getByRole('button', {
    name: 'Save and close tabs',
    exact: true,
  })
  const list = dialog.getByRole('region', { name: 'Tabs in this capture' })
  await expect(dialog.getByText('Excluded · Pinned')).toBeVisible()
  await expect(
    dialog.getByText('Excluded · URL not eligible').first(),
  ).toBeVisible()
  await expect(dialog.getByText('Tab source')).toBeVisible()
  expect(await savedUrls(serviceWorker)).toEqual([])
  await expect(cancel).toBeFocused()

  await preview.setViewportSize({ width: 380, height: 620 })
  await expect(list).toHaveJSProperty('scrollTop', 0)
  expect(
    await list.evaluate(
      (element) => element.scrollHeight > element.clientHeight,
    ),
  ).toBe(true)
  await expect(saveAndClose).toBeInViewport()
  await preview.keyboard.press('Tab')
  await expect(saveOnly).toBeFocused()
  await preview.keyboard.press('Tab')
  await expect(saveAndClose).toBeFocused()
  await preview.keyboard.press('Tab')
  await expect(list).toBeFocused()
  await expect(saveAndClose).toBeEnabled()
  const accessibility = await new AxeBuilder({ page: preview }).analyze()
  expect(accessibility.violations).toEqual([])

  await preview.setViewportSize({ width: 940, height: 760 })
  await cancel.focus()
  const screenshot = await preview.screenshot({
    path: testInfo.outputPath('capture-preview.png'),
  })
  await testInfo.attach('Capture preview', {
    body: screenshot,
    contentType: 'image/png',
  })
  const closed = preview.waitForEvent('close')
  await preview.keyboard.press('Escape')
  await closed
  expect(await savedUrls(serviceWorker)).toEqual([])
  expect([source, pinned, excluded].every((tab) => !tab.isClosed())).toBe(true)
  expect(await readSettings()).toEqual(beforeSettings)
})

test('window menu saves without closing, including after the MV3 worker stops', async ({
  extensionContext,
  serviceWorker,
}) => {
  const source = await openFixture(extensionContext, 'only')
  await requestMenuPreview(serviceWorker, source.url(), 'saveAllTabs')
  const preview = await openPreviewPage(extensionContext)
  const saveOnly = preview.getByRole('button', { name: 'Save only' })
  await expect(saveOnly).toBeEnabled()
  expect(await savedUrls(serviceWorker)).toEqual([])

  const workerUrl = serviceWorker.url()
  const lifecycle = await stopWorker(extensionContext, preview, serviceWorker)
  await saveOnly.focus()
  await preview.keyboard.press('Enter')
  await expect(preview.getByRole('status')).toHaveText(
    /Saved: 1 · Failed: 0 · Skipped: \d+ · Closed: 0/,
  )
  const worker = await currentWorker(extensionContext, workerUrl)
  expect(await savedUrls(worker)).toEqual([fixtureUrl('only')])
  expect(source.isClosed()).toBe(false)
  await lifecycle.detach()
})

test('all-windows preview skips tabs that navigate, move or close and ignores newly opened tabs', async ({
  extensionContext,
  serviceWorker,
}) => {
  const navigated = await openFixture(extensionContext, 'navigated')
  const moved = await openFixture(extensionContext, 'moved')
  const disappeared = await openFixture(extensionContext, 'disappeared')
  const source = await openFixture(extensionContext, 'unchanged')
  const secondWindowOpened = extensionContext.waitForEvent('page')
  const secondWindow = await serviceWorker.evaluate(
    async () => (await chrome.windows.create({ url: 'about:blank' }))?.id,
  )
  assert.ok(secondWindow !== undefined)
  const foreign = await secondWindowOpened
  await foreign.goto(fixtureUrl('second-window'))
  await requestMenuPreview(serviceWorker, source.url(), 'saveAllWindowsTabs')
  const preview = await openPreviewPage(extensionContext)
  await expect(preview.getByText('Tab second-window')).toBeVisible()
  await expect(preview.getByRole('heading', { name: 'Window 2' })).toBeVisible()

  await navigated.goto(fixtureUrl('changed-url'))
  await serviceWorker.evaluate(
    async ({ url, windowId }) => {
      const [tab] = await chrome.tabs.query({ url })
      if (tab?.id === undefined) {
        throw new Error('Moved fixture tab unavailable')
      }
      await chrome.tabs.move(tab.id, { windowId, index: -1 })
    },
    { url: moved.url(), windowId: secondWindow },
  )
  await disappeared.close()
  const late = await openFixture(extensionContext, 'late')

  await preview
    .getByRole('button', { name: 'Save and close tabs', exact: true })
    .click()
  await expect(preview.getByRole('status')).toHaveText(
    /Saved: 2 · Failed: 0 · Skipped: \d+ · Closed: 2/,
  )
  expect(await savedUrls(serviceWorker)).toEqual([
    fixtureUrl('second-window'),
    fixtureUrl('unchanged'),
  ])
  expect(source.isClosed()).toBe(true)
  expect(foreign.isClosed()).toBe(true)
  expect([navigated, moved, late].every((tab) => !tab.isClosed())).toBe(true)
})

test('an empty window preview explains exclusions and disables both save decisions in Japanese', async ({
  extensionContext,
  serviceWorker,
}) => {
  await seedStorage(
    serviceWorker,
    createBaseSeed({
      userSettings: {
        ...defaultUserSettings,
        language: 'ja',
        excludePatterns: [...defaultUserSettings.excludePatterns, '/excluded'],
      },
    }),
  )
  const source = await openFixture(extensionContext, 'excluded')
  await requestMenuPreview(serviceWorker, source.url(), 'saveAllTabs')
  const preview = await openPreviewPage(extensionContext)
  const dialog = preview.getByRole('dialog', { name: '保存するタブを確認' })
  await expect(dialog.getByText('保存できるタブがありません。')).toBeVisible()
  await expect(dialog.getByRole('button', { name: '保存のみ' })).toBeDisabled()
  await expect(
    dialog.getByRole('button', { name: '保存してタブを閉じる', exact: true }),
  ).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'キャンセル' })).toBeEnabled()
})
