import assert from 'node:assert/strict'

import type { BrowserContext, Worker } from '@playwright/test'

import {
  createBaseSeed,
  expect,
  getExtensionUrl,
  readPersistenceV2SavedTabsSnapshot,
  seedStorage,
  test,
  triggerToolbarAction,
  waitForPersistenceV2Ready,
} from './helpers/extension'

const origin = 'https://last-window.example.test'
const otherUrl = 'https://other-site.example.test/kept'
const sourceUrls = [`${origin}/first`, `${origin}/second`]

const readTabs = async (worker: Worker) =>
  worker.evaluate(async () =>
    (await chrome.tabs.query({})).map(({ active, pinned, url }) => ({
      active,
      pinned,
      url,
    })),
  )

const readSavedUrls = async (worker: Worker) =>
  (await readPersistenceV2SavedTabsSnapshot(worker)).urls
    .map(({ url }) => url)
    .toSorted((left, right) => left.localeCompare(right))

/** 1つのウィンドウに、同じサイトのタブだけが開いている状態を作る。 */
const openOnlySourceTabs = async (context: BrowserContext, worker: Worker) => {
  await context.route(/^https:\/\/[^/]+\.example\.test\//u, async (route) => {
    await route.fulfill({
      body: '<!doctype html><title>Last window fixture</title>',
      contentType: 'text/html',
    })
  })
  await seedStorage(worker, createBaseSeed())
  await waitForPersistenceV2Ready(worker)
  const initialPages = context.pages()
  const first = await context.newPage()
  await first.goto(sourceUrls[0] ?? '')
  const second = await context.newPage()
  await second.goto(sourceUrls[1] ?? '')
  await Promise.all(initialPages.map(async (page) => page.close()))
  await expect
    .poll(async () => (await readTabs(worker)).map(({ url }) => url))
    .toEqual(sourceUrls)
  return second
}

test('same-domain save keeps the last window open on the saved list', async ({
  extensionContext,
  extensionId,
  serviceWorker,
}) => {
  const source = await openOnlySourceTabs(extensionContext, serviceWorker)

  await triggerToolbarAction(extensionContext, source, extensionId)

  await expect
    .poll(async () => readTabs(serviceWorker))
    .toEqual([
      {
        active: true,
        pinned: true,
        url: expect.stringContaining(
          getExtensionUrl(extensionId, 'app.html#/saved-tabs'),
        ),
      },
    ])
  expect(await readSavedUrls(serviceWorker)).toEqual(sourceUrls)
  const [savedList] = extensionContext.pages()
  assert.ok(savedList)
  await expect(
    savedList.getByRole('link', { name: 'Last window fixture' }),
  ).toHaveCount(sourceUrls.length)
})

for (const placement of ['tab', 'window'] as const) {
  test(`same-domain save does not open the saved list when another ${placement} remains`, async ({
    extensionContext,
    extensionId,
    serviceWorker,
  }) => {
    const source = await openOnlySourceTabs(extensionContext, serviceWorker)
    await serviceWorker.evaluate(
      async ({ kind, url }) => {
        if (kind === 'tab') {
          await chrome.tabs.create({ active: false, url })
        } else {
          await chrome.windows.create({ focused: false, url })
        }
      },
      { kind: placement, url: otherUrl },
    )
    await expect
      .poll(async () => (await readTabs(serviceWorker)).map(({ url }) => url))
      .toContain(otherUrl)

    await triggerToolbarAction(extensionContext, source, extensionId)

    await expect
      .poll(async () => (await readTabs(serviceWorker)).map(({ url }) => url))
      .toEqual([otherUrl])
    expect(await readSavedUrls(serviceWorker)).toEqual(sourceUrls)
  })
}
