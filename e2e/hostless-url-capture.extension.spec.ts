import { writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

import type { BrowserContext, Worker } from '@playwright/test'

import {
  createBaseSeed,
  defaultUserSettings,
  expect,
  getExtensionUrl,
  readPersistenceV2SavedTabsSnapshot,
  seedPersistenceV2SavedTabs,
  seedStorage,
  test,
  triggerToolbarAction,
  waitForPersistenceV2Ready,
} from './helpers/extension'

const origin = 'https://hostless-capture.example.test'
const existingDomain = 'already-saved.example.test'

const savedRecord = (id: string, url: string, title: string) => ({
  firstSavedAt: 1,
  id,
  lastSavedAt: 1,
  normalizedUrl: url,
  title,
  updatedAt: 1,
  url,
})

const domainCollection = (id: string, domain: string, sortOrder: number) => ({
  createdAt: 1,
  definition: { domain, type: 'domain' },
  id,
  name: domain,
  sortOrder,
  updatedAt: 1,
})

const membership = (collectionId: string, urlId: string) => ({
  addedAt: 1,
  collectionId,
  sortOrder: 0,
  updatedAt: 1,
  urlId,
})

const existingUrl = savedRecord(
  'existing-url',
  `https://${existingDomain}/kept`,
  'Previously saved page',
)

const seedSettings = async (worker: Worker, language: 'en' | 'ja') => {
  await seedStorage(
    worker,
    createBaseSeed({
      userSettings: {
        ...defaultUserSettings,
        clickBehavior: 'saveWindowTabs',
        language,
      },
    }),
  )
  await waitForPersistenceV2Ready(worker)
}

const recordNotifications = async (worker: Worker) =>
  worker.evaluateHandle(() => {
    const messages: string[] = []
    Object.defineProperty(chrome.notifications, 'create', {
      configurable: true,
      value: async (options: chrome.notifications.NotificationOptions) => {
        messages.push(options.message ?? '')
        return 'hostless-capture'
      },
    })
    return messages
  })

const openPage = async (context: BrowserContext, url: string) => {
  const page = await context.newPage()
  await page.goto(url)
  return page
}

const openSavedTabs = async (context: BrowserContext, extensionId: string) =>
  openPage(context, getExtensionUrl(extensionId, 'saved-tabs.html'))

test('saving a window with file, data and blob tabs keeps the saved list readable and those tabs open', async ({
  extensionContext,
  extensionId,
  serviceWorker,
}, testInfo) => {
  await seedSettings(serviceWorker, 'en')
  await seedPersistenceV2SavedTabs(serviceWorker, {
    categories: [],
    collections: [domainCollection('existing', existingDomain, 0)],
    groups: [],
    memberships: [membership('existing', existingUrl.id)],
    urls: [existingUrl],
  })
  await extensionContext.route(`${origin}/**`, async (route) =>
    route.fulfill({
      body: '<!doctype html><title>Web fixture</title>',
      contentType: 'text/html',
    }),
  )
  const notes = testInfo.outputPath('notes.txt')
  await writeFile(notes, 'local notes')

  const file = await openPage(extensionContext, pathToFileURL(notes).href)
  const data = await openPage(extensionContext, 'data:text/html,inline')
  const web = await openPage(extensionContext, `${origin}/article`)
  const blobOpened = extensionContext.waitForEvent('page')
  await web.evaluate(() => {
    window.open(URL.createObjectURL(new Blob(['blob'])))
  })
  const blob = await blobOpened
  await expect.poll(() => blob.url()).toMatch(/^blob:/)
  await web.bringToFront()

  const notifications = await recordNotifications(serviceWorker)
  await triggerToolbarAction(extensionContext, web, extensionId)
  await expect.poll(() => web.isClosed()).toBe(true)

  const saved = await openSavedTabs(extensionContext, extensionId)
  await expect(saved.getByText('Previously saved page')).toBeVisible()
  await expect(saved.getByText('Web fixture')).toBeVisible()
  expect([file, data, blob].map((page) => page.isClosed())).toEqual([
    false,
    false,
    false,
  ])
  const snapshot = await readPersistenceV2SavedTabsSnapshot(serviceWorker)
  expect(new Set(snapshot.urls.map(({ url }) => url))).toEqual(
    new Set([existingUrl.url, `${origin}/article`]),
  )
  expect((await notifications.jsonValue()).join('\n')).toMatch(
    /Not saved and left open: \d+\. TABBIN cannot reopen URLs such as file:\/\//,
  )
})

test('a list that already contains a group without a domain is readable and that group can be deleted', async ({
  extensionContext,
  extensionId,
  serviceWorker,
}) => {
  await seedSettings(serviceWorker, 'en')
  const localFile = savedRecord(
    'local-url',
    'file:///Users/example/notes.txt',
    'notes.txt',
  )
  await seedPersistenceV2SavedTabs(serviceWorker, {
    categories: [],
    collections: [
      domainCollection('existing', existingDomain, 0),
      domainCollection('hostless', '', 1024),
    ],
    groups: [],
    memberships: [
      membership('existing', existingUrl.id),
      membership('hostless', localFile.id),
    ],
    urls: [existingUrl, localFile],
  })

  const saved = await openSavedTabs(extensionContext, extensionId)
  await expect(saved.getByText('Previously saved page')).toBeVisible()
  const card = saved.locator('[data-domain-id="hostless"]')
  await expect(
    card.getByRole('heading', { name: 'No domain (such as file://)' }),
  ).toBeVisible()
  await expect(card.getByText('notes.txt')).toBeVisible()

  const search = saved.getByRole('textbox', { name: 'Search', exact: true })
  await search.fill('no domain')
  await expect(saved.getByText('Previously saved page')).toHaveCount(0)
  await expect(card.getByText('notes.txt')).toBeVisible()
  await search.fill('')
  await expect(saved.getByText('Previously saved page')).toBeVisible()

  await card.getByText('notes.txt').hover()
  await card
    .getByTestId('sortable-url-item')
    .getByRole('button', { name: /delete/i })
    .click()
  await expect(card).toHaveCount(0)
  await expect
    .poll(async () =>
      (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).urls.map(
        ({ id }) => id,
      ),
    )
    .toEqual([existingUrl.id])
  await saved.reload()
  await expect(saved.getByText('Previously saved page')).toBeVisible()
})
