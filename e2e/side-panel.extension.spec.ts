import { writeFile } from 'node:fs/promises'
import path from 'node:path'

import {
  navigateAfterFirefoxInstall,
  withFirefoxExtension,
} from '#firefox-extension-session'

import {
  createCustomCollectionFixture,
  createExamplePersistenceFixture,
  createMembershipFixture,
} from '@/test/fixtures/persistenceBrowserFixtures'

import { assertNoAxeViolations } from './helpers/axe'
import {
  createBaseSeed,
  defaultUserSettings,
  expect,
  getExtensionUrl,
  readPersistenceV2SavedTabsSnapshot,
  seedSavedTabsFixture,
  test,
} from './helpers/extension'
import { withLocalPage } from './helpers/firefox-local-server'
import {
  clickFirefox,
  seedFirefox,
  typeFirefox,
} from './helpers/firefox-native'
import { createSearchFixture } from './helpers/search-performance'
import { currentWorker, stopWorker } from './helpers/worker-lifecycle'

const pocDir = path.resolve('.output/side-panel-poc')
const isPoc =
  path.resolve(process.env.TABBIN_E2E_EXTENSION_PATH ?? '') ===
  path.join(pocDir, 'chrome-mv3')
const fixture = () => {
  const now = Date.now()
  const base = createExamplePersistenceFixture(now)
  return {
    storage: createBaseSeed({
      userSettings: { ...defaultUserSettings, language: 'ja' },
    }),
    persistence: {
      ...base,
      collections: [
        ...base.collections,
        createCustomCollectionFixture('project', '参考資料', now),
      ],
      memberships: [
        ...base.memberships,
        createMembershipFixture('project', 'url-example', now),
      ],
    },
  }
}

test('only the explicit trial build registers the window side panel', async ({
  serviceWorker,
}) => {
  const manifest = await serviceWorker.evaluate(() =>
    chrome.runtime.getManifest(),
  )
  expect(manifest.permissions?.includes('sidePanel')).toBe(isPoc)
  expect(manifest.side_panel).toEqual(
    isPoc ? { default_path: 'sidepanel.html' } : undefined,
  )
})

if (isPoc) {
  test('a moved launcher opens the panel only in its new window', async ({
    extensionId,
    page,
    serviceWorker,
  }) => {
    await seedSavedTabsFixture(serviceWorker, fixture())
    await page.goto(getExtensionUrl(extensionId, 'launcher.html'))
    const open = page.getByRole('button', { name: 'サイドパネルを開く' })
    await expect(open).toBeEnabled()
    const launcher = await page.evaluate(async () => chrome.tabs.getCurrent())
    expect(launcher?.id).toBeDefined()
    const destination = await serviceWorker.evaluate(
      async (id) => (await chrome.windows.create({ tabId: id }))?.id,
      launcher?.id,
    )
    expect(destination).toBeDefined()
    expect(destination).not.toBe(launcher?.windowId)
    await expect
      .poll(async () =>
        page.evaluate(async () => (await chrome.tabs.getCurrent())?.windowId),
      )
      .toBe(destination)
    // A side panel's runtime context can report WINDOW_ID_NONE. The open
    // event identifies the window that actually received the panel.
    const openedIn = await page.evaluateHandle(() => {
      const windows: number[] = []
      chrome.sidePanel.onOpened.addListener(({ windowId }) => {
        windows.push(windowId)
      })
      return windows
    })
    await open.click()
    await expect.poll(async () => openedIn.jsonValue()).toEqual([destination])
  })

  test('the launcher opens a native panel and saves the active tab without closing it', async ({
    extensionId,
    extensionContext,
    page,
    serviceWorker,
  }) => {
    await seedSavedTabsFixture(serviceWorker, fixture())
    await page.goto(getExtensionUrl(extensionId, 'launcher.html'))
    await page.getByRole('button', { name: 'サイドパネルを開く' }).click()
    const panelUrl = getExtensionUrl(extensionId, 'sidepanel.html')
    await expect
      .poll(async () =>
        serviceWorker.evaluate(async () =>
          (await chrome.runtime.getContexts({})).map((c) => c.contextType),
        ),
      )
      .toContain('SIDE_PANEL')
    // Chromium exposes the panel as an extension view, not a Playwright tab.
    const panelText = async () =>
      page.evaluate(
        (url) =>
          chrome.extension.getViews().find((view) => view.location.href === url)
            ?.document.body.textContent,
        panelUrl,
      )
    await expect.poll(panelText).toContain('Example Home')
    await page.goto(
      getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=domain'),
    )
    const destination = 'https://panel.test/guide'
    await extensionContext.route(destination, async (route) =>
      route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<title>閲覧中の資料</title>',
      }),
    )
    const active = await extensionContext.newPage()
    await active.goto(destination)
    await active.bringToFront()
    const save = async () =>
      page.evaluate((url) => {
        const button = chrome.extension
          .getViews()
          .find((view) => view.location.href === url)
          ?.document.querySelector<HTMLButtonElement>('.panel-save:enabled')
        if (!button) {
          throw new Error('Panel save is not available')
        }
        button.click()
      }, panelUrl)
    await save()
    await expect.poll(panelText).toContain('閲覧中の資料')
    await expect(page.getByText('閲覧中の資料', { exact: true })).toBeVisible()
    await expect(active).toHaveURL(destination)
    await save()
    await expect
      .poll(async () =>
        page.evaluate(
          (url) =>
            Boolean(
              chrome.extension
                .getViews()
                .find((view) => view.location.href === url)
                ?.document.querySelector('.panel-save:enabled'),
            ),
          panelUrl,
        ),
      )
      .toBe(true)
    expect(
      (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).urls.filter(
        (row) => row.url === destination,
      ),
    ).toHaveLength(1)
    await page.evaluate(
      async (url) =>
        chrome.runtime.sendMessage({ action: 'removeUrlFromStorage', url }),
      destination,
    )
    await expect.poll(panelText).toContain('Example Home')
    await expect.poll(panelText).not.toContain('閲覧中の資料')
    await expect(active).toHaveURL(destination)
    await page.evaluate(async () =>
      chrome.sidePanel.close({
        windowId:
          (await chrome.windows.getCurrent()).id ??
          chrome.windows.WINDOW_ID_CURRENT,
      }),
    )
    await expect.poll(panelText).toBeUndefined()
    await page.goto(getExtensionUrl(extensionId, 'launcher.html'))
    await page.getByRole('button', { name: 'サイドパネルを開く' }).click()
    await expect.poll(panelText).toContain('Example Home')
    await expect.poll(panelText).not.toContain('閲覧中の資料')
  })

  test('narrow panel search, keyboard restore and worker restart share page data', async ({
    extensionId,
    extensionContext,
    serviceWorker,
    page,
  }, testInfo) => {
    await seedSavedTabsFixture(serviceWorker, fixture())
    const url = getExtensionUrl(extensionId, 'sidepanel.html')
    await page.setViewportSize({ width: 250, height: 360 })
    await page.goto(url)
    const result = page.getByRole('button', { name: /Example Home/ })
    await expect(result).toBeVisible()
    const search = page.getByRole('searchbox')
    await page.getByRole('button', { name: /現在のタブを保存/ }).focus()
    await page.keyboard.press('Tab')
    await expect(search).toBeFocused()
    await search.fill('missing')
    await expect(result).toHaveCount(0)
    await search.fill('Example')
    await page.getByRole('button', { name: /カスタム/ }).click()
    await expect(page.getByText('参考資料')).toBeVisible()
    await expect(result).toBeVisible()
    await expect(search).toHaveValue('Example')
    await assertNoAxeViolations(page, 'panel')
    await expect
      .poll(async () =>
        page.evaluate(() => document.documentElement.scrollWidth),
      )
      .toBe(250)
    await page.setViewportSize({ width: 320, height: 500 })
    await expect
      .poll(async () =>
        page.evaluate(() => document.documentElement.scrollWidth),
      )
      .toBe(320)
    await page.screenshot({ path: testInfo.outputPath('panel.png') })
    await page.setViewportSize({ width: 450, height: 500 })
    await expect
      .poll(async () =>
        page.evaluate(() => document.documentElement.scrollWidth),
      )
      .toBe(450)
    const before = await readPersistenceV2SavedTabsSnapshot(serviceWorker)
    await serviceWorker.evaluate(() => {
      Object.assign(globalThis, { __tabbinWorkerLifetimeMarker: 'before-stop' })
    })
    const cdp = await stopWorker(extensionContext, page, serviceWorker)
    await page.evaluate(async () =>
      chrome.runtime.sendMessage({ action: 'getAlarmStatus' }),
    )
    const restarted = await currentWorker(extensionContext, serviceWorker.url())
    expect(await readPersistenceV2SavedTabsSnapshot(restarted)).toEqual(before)
    await cdp.detach()
    await expect(search).toHaveValue('Example')
    await extensionContext.route('https://example.com/', async (route) =>
      route.fulfill({ body: 'Restored' }),
    )
    const opened = extensionContext.waitForEvent('page')
    await result.press('Enter')
    await expect(await opened).toHaveURL('https://example.com/')
    await expect(result).toHaveCount(0)
    await page.reload()
    await expect(page.getByText('保存されたタブはありません')).toBeVisible()
  })

  test('panel renders and filters a thousand saved URLs at narrow width', async ({
    page,
    serviceWorker,
    extensionId,
  }, testInfo) => {
    await seedSavedTabsFixture(serviceWorker, createSearchFixture(1000))
    await page.setViewportSize({ width: 250, height: 500 })
    await page.goto(getExtensionUrl(extensionId, 'sidepanel.html'))
    const rows = page.locator('li button')
    await expect(rows).toHaveCount(1000)
    const initial = await page.evaluate(() => performance.now())
    await rows.last().focus()
    await expect(rows.last()).toBeInViewport()
    await expect
      .poll(async () =>
        page.evaluate(() => document.documentElement.scrollWidth),
      )
      .toBe(250)
    const search = page.getByRole('searchbox')
    const measure = async (title: string) => {
      await search.evaluate((input) => {
        input.addEventListener(
          'input',
          () => {
            performance.mark('input')
          },
          { capture: true, once: true },
        )
      })
      await search.fill(title)
      await expect(rows).toHaveCount(1)
      await expect(rows).toContainText(title)
      return page.evaluate(async () => {
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        )
        return performance.measure('query', 'input').duration
      })
    }
    const domain = await measure('琥珀夜空')
    await page.getByRole('button', { name: /カスタム/ }).click()
    await expect(page.getByText('Synthetic project 0')).toBeVisible()
    const custom = await measure('深緑渓谷')
    const timings = testInfo.outputPath('timings.json')
    await writeFile(timings, JSON.stringify({ initial, domain, custom }))
    await testInfo.attach('panel-timings', { path: timings })
  })

  if (process.env.FIREFOX_EXTENSION_SMOKE === '1') {
    test('Firefox sidebar opens on demand and shares the searchable extension page', async () => {
      await withFirefoxExtension(
        path.join(pocDir, 'firefox-mv2'),
        async (session) => {
          await navigateAfterFirefoxInstall(session, 'options.html')
          await seedFirefox(session, fixture())
          await session.navigate('launcher.html')
          const isOpen = async () =>
            session.evaluate('return browser.sidebarAction.isOpen({})')
          expect(await isOpen()).toBe(false)
          await expect
            .poll(async () =>
              session.evaluate(
                'return document.querySelector("button")?.disabled',
              ),
            )
            .toBe(false)
          await clickFirefox(session, 'button')
          await expect.poll(isOpen).toBe(true)
          await withLocalPage(async (origin) => {
            const url = `${origin}/article`
            const sidebar =
              'browser.extension.getViews({type:"sidebar"})[0].document'
            const count = async () =>
              session.evaluate(
                'return browser.tabs.query({}).then(tabs=>tabs.filter(t=>t.url===arguments[0]).length)',
                [url],
              )
            await expect
              .poll(async () =>
                session.evaluate(`return ${sidebar}.body.textContent`),
              )
              .toContain('Example Home')
            await session.evaluate(
              'return browser.tabs.create({url:arguments[0],active:true})',
              [url],
            )
            await expect
              .poll(async () =>
                session.evaluate(
                  'return browser.tabs.query({active:true,currentWindow:true}).then(([t])=>t.title)',
                ),
              )
              .toBe('Selected tab fixture')
            await session.evaluate(
              `${sidebar}.querySelector(".panel-save").click()`,
            )
            await expect
              .poll(async () =>
                session.evaluate(`return ${sidebar}.body.textContent`),
              )
              .toContain('Selected tab fixture')
            expect(await count()).toBe(1)
            await session.evaluate(
              `Array.from(${sidebar}.querySelectorAll("li button")).find(b=>b.textContent.includes("Selected tab fixture")).click()`,
            )
            await expect.poll(count).toBe(2)
          })
          await session.navigate('sidepanel.html')
          const content = async () =>
            session.evaluate('return document.body.innerText')
          await expect.poll(content).toContain('Example Home')
          await typeFirefox(session, 'input', 'missing')
          await expect.poll(content).not.toContain('Example Home')
          await typeFirefox(session, 'input', 'Example')
          await expect.poll(content).toContain('Example Home')
          await clickFirefox(session, 'button[value=custom]')
          await expect.poll(content).toContain('参考資料')
          await expect.poll(isOpen).toBe(true)
        },
      )
    })
  }
}
