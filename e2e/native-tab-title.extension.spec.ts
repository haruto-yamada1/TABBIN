import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { ServerResponse } from 'node:http'

import type { BrowserContext, Page, Worker } from '@playwright/test'

import {
  createMembershipFixture,
  createUrlFixture,
} from '@/test/fixtures/persistenceBrowserFixtures'

import { exportFullBackup } from './helpers/backup-export'
import { openPreviewPage, requestMenuPreview } from './helpers/capture-preview'
import {
  defaultUserSettings,
  expect,
  getExtensionUrl,
  readPersistenceV2SavedTabsSnapshot,
  readPersistenceV2Store,
  seedSavedTabsFixture,
  triggerToolbarAction,
} from './helpers/extension'
import {
  allowUnpackedReload,
  updateExtension,
} from './helpers/extension-update'
import {
  createNativeTitleSeed,
  expectNativeTitle,
  nativeTitleUrls,
  test,
  readInjectedNativeTitle,
  routeNativeTitlePages,
} from './helpers/native-tab-title'

test('production optional permissions prevent title injection even with a stored opt-in', async ({
  extensionContext,
  extensionId,
  page,
  serviceWorker,
}) => {
  await routeNativeTitlePages(extensionContext)
  await seedSavedTabsFixture(serviceWorker, createNativeTitleSeed())
  await page.goto(getExtensionUrl(extensionId, 'app.html#/options'))
  const setting = page.locator('#saved-tab-title-indicator')
  await expect(setting).not.toBeChecked()
  expect(
    await page.evaluate(async () =>
      chrome.permissions.contains({
        permissions: ['scripting'],
        origins: ['http://*/*', 'https://*/*'],
      }),
    ),
  ).toBe(false)
  await serviceWorker.evaluate(async () =>
    chrome.storage.local.set({ savedTabTitleIndicatorEnabled: true }),
  )
  const article = await extensionContext.newPage()
  await article.goto(nativeTitleUrls.article)
  await expectNativeTitle(article, serviceWorker, 'Article')
  expect(
    await readInjectedNativeTitle(serviceWorker, nativeTitleUrls.article),
  ).toBeNull()
  await expect(setting).not.toBeChecked()
})

test.describe('pregranted optional native title access', () => {
  test.use({ pregrantNativeTitle: true })

  test('native tab titles follow exact saved membership, site changes and opt-out', async ({
    extensionContext,
    extensionId,
    page,
    serviceWorker,
  }, testInfo) => {
    await routeNativeTitlePages(extensionContext)
    await seedSavedTabsFixture(serviceWorker, createNativeTitleSeed())
    const appUrl = getExtensionUrl(extensionId, 'app.html')
    await page.goto(`${appUrl}#/options`)
    const setting = page.locator('#saved-tab-title-indicator')
    await expect(setting).not.toBeChecked()
    expect(
      await page.evaluate(async () =>
        chrome.permissions.contains({
          permissions: ['scripting'],
          origins: ['http://*/*', 'https://*/*'],
        }),
      ),
    ).toBe(true)
    const manifest = await page.evaluate(() => chrome.runtime.getManifest())
    expect(manifest.permissions).not.toContain('scripting')
    expect(manifest.optional_permissions).toEqual(['scripting'])
    expect(manifest.optional_host_permissions).toEqual([
      'http://*/*',
      'https://*/*',
    ])
    const article = await extensionContext.newPage()
    const checkmark = await extensionContext.newPage()
    const unsaved = await extensionContext.newPage()
    const hash = await extensionContext.newPage()
    await article.goto(nativeTitleUrls.article)
    await checkmark.goto(nativeTitleUrls.checkmark)
    await unsaved.goto(nativeTitleUrls.unsaved)
    await hash.goto(`${nativeTitleUrls.article}#not-saved`)
    await expectNativeTitle(article, serviceWorker, 'Article')
    await expectNativeTitle(checkmark, serviceWorker, '✓ Site title')

    await setting.click()
    await expect(setting).toBeChecked()
    await expectNativeTitle(article, serviceWorker, '✓ Article')
    await expectNativeTitle(checkmark, serviceWorker, '✓ ✓ Site title')
    await expectNativeTitle(unsaved, serviceWorker, 'Unsaved article')
    await expectNativeTitle(hash, serviceWorker, 'Article')
    expect(
      await readInjectedNativeTitle(serviceWorker, nativeTitleUrls.checkmark),
    ).toEqual({
      baseTitle: '✓ Site title',
      displayTitle: '✓ ✓ Site title',
      url: nativeTitleUrls.checkmark,
    })

    const section = page.locator('section').filter({ has: setting })
    await section.screenshot({
      path: '/tmp/tabbin-native-title-options-en.png',
    })
    await testInfo.attach('native-title-options-en', {
      path: '/tmp/tabbin-native-title-options-en.png',
      contentType: 'image/png',
    })
    await page.evaluate(async () => {
      const { userSettings } = await chrome.storage.local.get('userSettings')
      await chrome.storage.local.set({
        userSettings: { ...userSettings, language: 'ja' },
      })
    })
    await expect(section).toContainText('ブラウザタブの保存済みマーク')
    await section.screenshot({
      path: '/tmp/tabbin-native-title-options-ja.png',
    })
    await testInfo.attach('native-title-options-ja', {
      path: '/tmp/tabbin-native-title-options-ja.png',
      contentType: 'image/png',
    })
    await page.evaluate(async () => {
      const { userSettings } = await chrome.storage.local.get('userSettings')
      await chrome.storage.local.set({
        userSettings: { ...userSettings, language: 'en' },
      })
    })

    await article.evaluate(() => history.pushState({}, '', '#not-saved'))
    await expectNativeTitle(article, serviceWorker, 'Article')
    await article.evaluate(() => history.replaceState({}, '', '/article'))
    await expectNativeTitle(article, serviceWorker, '✓ Article')
    await article.evaluate(() => {
      document.title = 'Live site update'
    })
    await expectNativeTitle(article, serviceWorker, '✓ Live site update')
    await article.goto(nativeTitleUrls.unsaved)
    await expectNativeTitle(article, serviceWorker, 'Unsaved article')
    await article.goto(nativeTitleUrls.article)
    await expectNativeTitle(article, serviceWorker, '✓ Article')

    await page.goto(`${appUrl}#/saved-tabs?mode=custom`)
    const customRow = page
      .getByTestId('project-url-item')
      .filter({ has: page.getByRole('link', { name: 'Article', exact: true }) })
    await customRow.hover()
    await customRow
      .getByRole('button', { name: 'Delete tab: Article', exact: true })
      .click()
    await expect(customRow).toBeHidden()
    // Deleting from Custom mode also removes the URL from Domain mode.
    await expectNativeTitle(article, serviceWorker, 'Article')
    await page.goto(`${appUrl}#/saved-tabs?mode=domain`)
    const domainRows = page.getByTestId('sortable-url-item')
    await expect(domainRows.getByRole('link')).toHaveText(['✓ Site title'])
    await expect
      .poll(async () =>
        (
          await readPersistenceV2Store<{ id: string }>(serviceWorker, 'urls')
        ).some(({ id }) => id === 'native-article'),
      )
      .toBe(false)
    await expectNativeTitle(checkmark, serviceWorker, '✓ ✓ Site title')

    await page.goto(`${appUrl}#/options`)
    await setting.click()
    await expect(setting).not.toBeChecked()
    await expectNativeTitle(checkmark, serviceWorker, '✓ Site title')
    expect(
      await readInjectedNativeTitle(serviceWorker, nativeTitleUrls.checkmark),
    ).toBeNull()
    await setting.click()
    await expect(setting).toBeChecked()
    await expectNativeTitle(checkmark, serviceWorker, '✓ ✓ Site title')

    await checkmark.evaluate(() => {
      document.title = '✓ Resaved site title'
    })
    await expectNativeTitle(checkmark, serviceWorker, '✓ ✓ Resaved site title')
    await checkmark.bringToFront()
    const closed = checkmark.waitForEvent('close')
    await triggerToolbarAction(extensionContext, checkmark, extensionId)
    await closed
    await expect
      .poll(
        async () =>
          (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).urls.find(
            (url) => url.url === nativeTitleUrls.checkmark,
          )?.title,
      )
      .toBe('✓ Resaved site title')
    await page.goto(`${appUrl}#/saved-tabs?mode=domain`)
    await expect(
      page.getByRole('link', { name: '✓ Resaved site title', exact: true }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: '✓ ✓ Resaved site title', exact: true }),
    ).toBeHidden()

    const revoked = await extensionContext.newPage()
    await revoked.goto(nativeTitleUrls.checkmark)
    await expectNativeTitle(revoked, serviceWorker, '✓ ✓ Site title')
    await page.goto(`${appUrl}#/options`)
    await expect(setting).toBeChecked()
    expect(
      await page.evaluate(async () =>
        chrome.permissions.remove({
          permissions: ['scripting'],
          origins: ['http://*/*', 'https://*/*'],
        }),
      ),
    ).toBe(true)
    expect(
      await page.evaluate(async () =>
        chrome.permissions.contains({
          permissions: ['scripting'],
          origins: ['http://*/*', 'https://*/*'],
        }),
      ),
    ).toBe(false)
    await expectNativeTitle(revoked, serviceWorker, '✓ Site title')
    await expect(setting).not.toBeChecked()
    expect(
      await readInjectedNativeTitle(serviceWorker, nativeTitleUrls.checkmark),
    ).toBeNull()
  })
})

test.describe('marked tabs left open across extension updates (#1335)', () => {
  test.use({ pregrantNativeTitle: true })

  test('keeps one mark, saves the original title and restores on opt-out', async ({
    extensionArtifact,
    extensionContext,
    extensionId,
    serviceWorker,
  }) => {
    await routeNativeTitlePages(extensionContext)
    await seedSavedTabsFixture(serviceWorker, createNativeTitleSeed())
    await allowUnpackedReload(extensionContext)
    await serviceWorker.evaluate(async () =>
      chrome.storage.local.set({ savedTabTitleIndicatorEnabled: true }),
    )
    const article = await extensionContext.newPage()
    const checkmark = await extensionContext.newPage()
    await article.goto(nativeTitleUrls.article)
    await checkmark.goto(nativeTitleUrls.checkmark)
    await expectNativeTitle(article, serviceWorker, '✓ Article')
    await expectNativeTitle(checkmark, serviceWorker, '✓ ✓ Site title')

    let worker = serviceWorker
    for (const version of ['99.0.1', '99.0.2']) {
      // eslint-disable-next-line eslint/no-await-in-loop -- each update must finish first
      worker = await updateExtension(
        extensionContext,
        extensionArtifact,
        worker,
        version,
      )
      // The updated build answers only after it has marked the open tab again.
      const updated = worker
      // eslint-disable-next-line eslint/no-await-in-loop -- check every update
      await expect
        .poll(async () =>
          readInjectedNativeTitle(updated, nativeTitleUrls.article),
        )
        .toEqual({
          baseTitle: 'Article',
          displayTitle: '✓ Article',
          url: nativeTitleUrls.article,
        })
      // eslint-disable-next-line eslint/no-await-in-loop -- check every update
      await expectNativeTitle(checkmark, worker, '✓ ✓ Site title')
    }

    await article.bringToFront()
    const closed = article.waitForEvent('close')
    await triggerToolbarAction(extensionContext, article, extensionId)
    await closed
    await expect
      .poll(
        async () =>
          (await readPersistenceV2SavedTabsSnapshot(worker)).urls.find(
            ({ url }) => url === nativeTitleUrls.article,
          )?.title,
      )
      .toBe('Article')

    await worker.evaluate(async () =>
      chrome.storage.local.set({ savedTabTitleIndicatorEnabled: false }),
    )
    await expectNativeTitle(checkmark, worker, '✓ Site title')
  })
})

/** 応答を `finish` まで閉じないページ。読み込みが終わらない状態を作る。 */
const startUnfinishedPage = async () => {
  let response: ServerResponse | undefined
  const server = createServer((_request, incoming) => {
    response = incoming
    incoming.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    // 題名を解析させるため、本文の途中まで送る。
    incoming.write(
      `<!doctype html><title>Loading article</title><body>${' '.repeat(4096)}`,
    )
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  assert.ok(address !== null && typeof address === 'object', 'No server port')
  return {
    url: `http://127.0.0.1:${address.port}/loading`,
    finish: () => response?.end('</body>'),
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

test.describe('saved marks with a page that never finishes loading (#1340)', () => {
  test.use({ pregrantNativeTitle: true })

  test('marks and restores other tabs, then marks the page once it finishes', async ({
    extensionContext,
    extensionId,
    page,
    serviceWorker,
  }) => {
    const unfinished = await startUnfinishedPage()
    try {
      await routeNativeTitlePages(extensionContext)
      const seed = createNativeTitleSeed()
      const now = Date.now()
      await seedSavedTabsFixture(serviceWorker, {
        ...seed,
        persistence: {
          ...seed.persistence,
          memberships: [
            ...seed.persistence.memberships,
            createMembershipFixture('native-project', 'native-loading', now, 2),
          ],
          urls: [
            ...seed.persistence.urls,
            createUrlFixture(
              'native-loading',
              unfinished.url,
              'Loading article',
              now,
            ),
          ],
        },
      })
      const loading = await extensionContext.newPage()
      await loading.goto(unfinished.url, { waitUntil: 'commit' })
      await expect(loading).toHaveTitle('Loading article')
      const article = await extensionContext.newPage()
      await article.goto(nativeTitleUrls.article)
      await page.goto(getExtensionUrl(extensionId, 'app.html#/options'))
      const setting = page.locator('#saved-tab-title-indicator')
      await setting.click()
      await expectNativeTitle(article, serviceWorker, '✓ Article')

      // A tab opened while the other page is still loading is marked too.
      const checkmark = await extensionContext.newPage()
      await checkmark.goto(nativeTitleUrls.checkmark)
      await expectNativeTitle(checkmark, serviceWorker, '✓ ✓ Site title')

      await setting.click()
      await expectNativeTitle(article, serviceWorker, 'Article')
      await expectNativeTitle(checkmark, serviceWorker, '✓ Site title')
      await setting.click()
      await expectNativeTitle(article, serviceWorker, '✓ Article')
      await expectNativeTitle(checkmark, serviceWorker, '✓ ✓ Site title')

      // `toHaveTitle` waits for no load event, so the page is still unfinished.
      await expect(loading).toHaveTitle('Loading article')
      unfinished.finish()
      await expectNativeTitle(loading, serviceWorker, '✓ Loading article')
    } finally {
      unfinished.close()
    }
  })
})

/** 保存済みマークの付いたタブを休止させ、まだ保存していないタブと並べる。 */
const openDiscardedMarkedTab = async (
  context: BrowserContext,
  extensionId: string,
  page: Page,
  worker: Worker,
) => {
  await routeNativeTitlePages(context)
  const seed = createNativeTitleSeed()
  await seedSavedTabsFixture(worker, {
    ...seed,
    storage: {
      ...seed.storage,
      userSettings: { ...defaultUserSettings, clickBehavior: 'saveWindowTabs' },
    },
  })
  await page.goto(getExtensionUrl(extensionId, 'app.html#/options'))
  await page.locator('#saved-tab-title-indicator').click()
  const article = await context.newPage()
  await article.goto(nativeTitleUrls.article)
  await expectNativeTitle(article, worker, '✓ Article')
  const unsaved = await context.newPage()
  await unsaved.goto(nativeTitleUrls.unsaved)
  await unsaved.bringToFront()

  const findArticleTab = async () =>
    worker.evaluate(async (url) => {
      const tabs = await chrome.tabs.query({})
      const found = tabs.find((tab) => tab.url === url)
      return found && { discarded: found.discarded, title: found.title }
    }, nativeTitleUrls.article)
  await worker.evaluate(async (url) => {
    const tabs = await chrome.tabs.query({})
    const target = tabs.find((tab) => tab.url === url)
    if (target?.id === undefined) {
      throw new Error('The marked tab is unavailable.')
    }
    await chrome.tabs.discard(target.id)
  }, nativeTitleUrls.article)
  await expect
    .poll(findArticleTab)
    .toEqual({ discarded: true, title: '✓ Article' })
  return { findArticleTab, unsaved }
}

test.describe('bulk capture with a sleeping marked tab (#1276)', () => {
  test.use({ pregrantNativeTitle: true })

  test('saves the other tabs and leaves the discarded tab open with a count', async ({
    extensionContext,
    extensionId,
    page,
    serviceWorker,
  }) => {
    const { findArticleTab, unsaved } = await openDiscardedMarkedTab(
      extensionContext,
      extensionId,
      page,
      serviceWorker,
    )

    const notifications = await serviceWorker.evaluateHandle(() => {
      const messages: string[] = []
      Object.defineProperty(chrome.notifications, 'create', {
        configurable: true,
        value: async (options: chrome.notifications.NotificationOptions) => {
          messages.push(options.message ?? '')
          return 'notification'
        },
      })
      return messages
    })
    const closed = unsaved.waitForEvent('close')
    await triggerToolbarAction(extensionContext, unsaved, extensionId)
    await closed

    expect(await notifications.jsonValue()).toEqual([
      expect.stringContaining('Not saved and left open: 1.'),
    ])
    expect(await findArticleTab()).toEqual({
      discarded: true,
      title: '✓ Article',
    })
    const { urls } = await readPersistenceV2SavedTabsSnapshot(serviceWorker)
    const titles = new Map(urls.map(({ title, url }) => [url, title]))
    expect(titles.get(nativeTitleUrls.unsaved)).toBe('Unsaved article')
    expect(titles.get(nativeTitleUrls.article)).toBe('Article')
  })

  test('the review screen explains why the discarded tab was not saved', async ({
    extensionContext,
    extensionId,
    page,
    serviceWorker,
  }) => {
    const { findArticleTab, unsaved } = await openDiscardedMarkedTab(
      extensionContext,
      extensionId,
      page,
      serviceWorker,
    )

    await requestMenuPreview(serviceWorker, unsaved.url(), 'saveAllTabs')
    const preview = await openPreviewPage(extensionContext)
    const closed = unsaved.waitForEvent('close')
    await preview.getByRole('button', { name: 'Save and close tabs' }).click()
    await closed

    await expect(preview.getByRole('status')).toContainText('Failed: 1')
    await expect(preview.getByRole('status')).toContainText(
      'Not saved and left open: 1. TABBIN could not confirm the original titles, for example because the tabs are inactive.',
    )
    expect(await findArticleTab()).toEqual({
      discarded: true,
      title: '✓ Article',
    })
  })
})

test.describe('native title persistence lifecycle', () => {
  test.use({ pregrantNativeTitle: true })

  test('Undo and Backup import refresh titles after a real MV3 worker stop', async ({
    extensionContext,
    extensionId,
    page,
    serviceWorker,
  }) => {
    await routeNativeTitlePages(extensionContext)
    await seedSavedTabsFixture(serviceWorker, createNativeTitleSeed())
    const appUrl = getExtensionUrl(extensionId, 'app.html')
    await page.goto(`${appUrl}#/options`)
    await page.locator('#saved-tab-title-indicator').click()
    const article = await extensionContext.newPage()
    const checkmark = await extensionContext.newPage()
    await article.goto(nativeTitleUrls.article)
    await checkmark.goto(nativeTitleUrls.checkmark)
    await expectNativeTitle(article, serviceWorker, '✓ Article')
    await page.goto(`${appUrl}#/saved-tabs?mode=custom`)
    const custom = page
      .getByTestId('project-url-item')
      .filter({ has: page.getByRole('link', { name: 'Article', exact: true }) })
    await custom.hover()
    await custom
      .getByRole('button', { name: 'Delete tab: Article', exact: true })
      .click()
    // Deleting from Custom mode also removes the URL from Domain mode.
    await expectNativeTitle(article, serviceWorker, 'Article')
    await page
      .locator('[data-sonner-toast][data-front="true"]')
      .getByRole('button', { name: 'Undo', exact: true })
      .click()
    await expectNativeTitle(article, serviceWorker, '✓ Article')
    const domain = page
      .getByTestId('sortable-url-item')
      .filter({ has: page.getByRole('link', { name: 'Article', exact: true }) })

    await page.goto(`${appUrl}#/options`)
    const downloading = page.waitForEvent('download')
    await exportFullBackup(page)
    const backupPath = await (await downloading).path()
    assert.ok(backupPath, 'Backup download missing')
    const content = await readFile(backupPath, 'utf8')
    expect(content).not.toContain('savedTabTitleIndicatorEnabled')
    expect(content).not.toContain('✓ Article')
    await page.goto(`${appUrl}#/saved-tabs?mode=domain`)
    await domain.hover()
    await domain
      .getByRole('button', { name: 'Delete tab: Article', exact: true })
      .click()
    await expectNativeTitle(article, serviceWorker, 'Article')
    await page.goto(`${appUrl}#/options`)
    await page.getByRole('button', { name: /import/i }).click()
    await page.getByTestId('hidden-file-input').setInputFiles({
      name: 'native-title-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(content),
    })
    const dialog = page.getByRole('dialog')
    const confirm = dialog.getByRole('button', { name: 'Confirm Import' })
    await expect(confirm).toBeEnabled()
    const cdp = await extensionContext.newCDPSession(page)
    let versionId: string | undefined
    let workerStatus: string | undefined
    cdp.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
      const version = versions.find(
        ({ scriptURL }) => scriptURL === serviceWorker.url(),
      )
      if (version) {
        versionId = version.versionId
        workerStatus = version.runningStatus
      }
    })
    await cdp.send('ServiceWorker.enable')
    await expect.poll(() => versionId).toBeDefined()
    assert.ok(versionId, 'Worker version missing')
    await cdp.send('ServiceWorker.stopWorker', { versionId })
    await expect.poll(() => workerStatus).toBe('stopped')
    await confirm.click()
    await expect(dialog).toBeHidden()
    // The app's post-commit relay wakes the stopped worker and re-reads IndexedDB.
    await expect(article).toHaveTitle('✓ Article')
    await expect(checkmark).toHaveTitle('✓ ✓ Site title')
    await expect.poll(() => workerStatus).toBe('running')
    expect(
      await page.evaluate(
        async () =>
          (await chrome.storage.local.get('savedTabTitleIndicatorEnabled'))
            .savedTabTitleIndicatorEnabled,
      ),
    ).toBe(true)
    await cdp.detach()
  })
})
