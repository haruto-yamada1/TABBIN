import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import type { BrowserContext, Page, Worker } from '@playwright/test'
import { z } from 'zod'

import {
  createBaseSeed,
  expect,
  getExtensionUrl,
  readPersistenceV2SavedTabsSnapshot,
  seedSavedTabsFixture,
} from './helpers/extension'
import { test } from './helpers/native-tab-title'

const origin = 'https://link-update.example.test'
const shortcut = {
  code: 'KeyZ',
  key: 'z',
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
}
const fixtureHtml = `<!doctype html><meta charset="utf-8"><title>Update fixture</title>
<style>body{margin:0;font:16px system-ui}#links{margin:60px 40px;display:grid;grid-template-columns:repeat(3,140px);gap:12px}a{height:24px}</style>
<div id="links"><a id="before" href="/before">Before update</a><a id="after" href="/after">After update</a><a id="again" href="/again">After second update</a><a id="rect-one" href="/rect-one">Rect one</a><a id="rect-two" href="/rect-two">Rect two</a></div>`

const prepare = async (context: BrowserContext, worker: Worker) => {
  await context.route(`${origin}/**`, async (route) =>
    route.fulfill({ contentType: 'text/html', body: fixtureHtml }),
  )
  await seedSavedTabsFixture(worker, {
    storage: createBaseSeed({
      linkCaptureSettings: {
        enabled: true,
        shortcut,
        clickEnabled: true,
        clickShortcut: shortcut,
      },
    }),
    persistence: {
      categories: [],
      collections: [],
      groups: [],
      memberships: [],
      urls: [],
    },
  })
}

const extensionsPage = async <T>(
  context: BrowserContext,
  run: (page: Page) => Promise<T>,
): Promise<T> => {
  const page = await context.newPage()
  try {
    await page.goto('chrome://extensions')
    return await run(page)
  } finally {
    await page.close()
  }
}

/** Chrome disables a reloaded unpacked extension outside developer mode. */
const allowUnpackedReload = async (context: BrowserContext) =>
  extensionsPage(context, async (page) =>
    page.evaluate(async () => {
      // Private to chrome://extensions, so @types/chrome does not declare it.
      const { developerPrivate } = chrome as unknown as {
        developerPrivate: {
          updateProfileConfiguration: (update: {
            inDeveloperMode: boolean
          }) => Promise<void>
        }
      }
      await developerPrivate.updateProfileConfiguration({
        inDeveloperMode: true,
      })
    }),
  )

const manifestSchema = z.object({ version: z.string() }).loose()

/** Raises the version in the disposable copy, then reloads it from disk. */
const updateExtension = async (
  context: BrowserContext,
  artifact: string,
  worker: Worker,
  version: string,
): Promise<Worker> => {
  const manifestPath = path.join(artifact, 'manifest.json')
  const manifest = manifestSchema.parse(
    JSON.parse(await readFile(manifestPath, 'utf8')),
  )
  await writeFile(manifestPath, JSON.stringify({ ...manifest, version }))
  const restarted = context.waitForEvent('serviceworker')
  await worker.evaluate(() => {
    // Reloading destroys this realm, so the call must outlive the evaluation.
    setTimeout(() => {
      chrome.runtime.reload()
    }, 0)
  })
  const updated = await restarted
  expect(
    await updated.evaluate(() => chrome.runtime.getManifest().version),
  ).toBe(version)
  return updated
}

/** Resolves once the updated build has injected into the still-open page. */
const waitForInjection = async (worker: Worker, url: string) => {
  await expect
    .poll(async () =>
      worker.evaluate(async (expectedUrl) => {
        const tab = (await chrome.tabs.query({})).find(
          (candidate) => candidate.url === expectedUrl,
        )
        if (tab?.id === undefined) {
          return false
        }
        const [result] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => Reflect.has(globalThis, '__tabbinLinkCapture'),
        })
        return result?.result === true
      }, url),
    )
    .toBe(true)
}

const savedUrls = async (context: BrowserContext, extensionId: string) => {
  const page = await context.newPage()
  try {
    await page.goto(getExtensionUrl(extensionId, 'icon/128.png'))
    const { urls } = await readPersistenceV2SavedTabsSnapshot(page)
    return urls.map(({ url }) => url).toSorted((a, b) => a.localeCompare(b))
  } finally {
    await page.close()
  }
}

const clickWithKey = async (page: Page, selector: string) => {
  await page.keyboard.down('z')
  await page.locator(selector).click()
  await page.keyboard.up('z')
}

const dragWithKey = async (page: Page, from: string, to: string) => {
  const first = await page.locator(from).boundingBox()
  const last = await page.locator(to).boundingBox()
  if (!first || !last) {
    throw new Error('Fixture anchors unavailable')
  }
  await page.keyboard.down('z')
  await page.mouse.move(first.x - 4, first.y - 4)
  await page.mouse.down()
  await page.mouse.move(last.x + last.width + 2, last.y + last.height + 2, {
    steps: 8,
  })
  await page.mouse.up()
  await page.keyboard.up('z')
}

test.describe('link capture on a page left open across extension updates', () => {
  test.use({ pregrantNativeTitle: true })

  test('key plus click and rectangle capture keep saving without a page reload', async ({
    extensionArtifact,
    extensionContext,
    extensionId,
    serviceWorker,
  }) => {
    await prepare(extensionContext, serviceWorker)
    await allowUnpackedReload(extensionContext)
    const sourceUrl = `${origin}/list`
    const source = await extensionContext.newPage()
    let navigations = 0
    await source.goto(sourceUrl)
    source.on('framenavigated', () => {
      navigations += 1
    })
    const overlay = source.locator('[data-tabbin-link-capture]')
    await expect(overlay).toHaveCount(1)
    await clickWithKey(source, '#before')
    await expect(source.getByRole('status')).toContainText('Saved: 1')

    const second = await updateExtension(
      extensionContext,
      extensionArtifact,
      serviceWorker,
      '99.0.1',
    )
    await waitForInjection(second, sourceUrl)
    // The page must not keep the previous version's controller or its panel.
    await expect(overlay).toHaveCount(1)
    await expect(source.getByRole('status')).toHaveCount(0)
    await clickWithKey(source, '#after')
    await expect(source.getByRole('status')).toContainText('Saved: 1')
    await dragWithKey(source, '#rect-one', '#rect-two')
    await expect(source.getByRole('status')).toContainText('Saved: 2')

    // Worker starts reinject the same build; the next update must still win.
    const third = await updateExtension(
      extensionContext,
      extensionArtifact,
      second,
      '99.0.2',
    )
    await waitForInjection(third, sourceUrl)
    await expect(overlay).toHaveCount(1)
    await clickWithKey(source, '#again')
    await expect(source.getByRole('status')).toContainText('Saved: 1')

    expect(navigations).toBe(0)
    await expect(source).toHaveURL(sourceUrl)
    expect(await savedUrls(extensionContext, extensionId)).toEqual(
      ['after', 'again', 'before', 'rect-one', 'rect-two'].map(
        (name) => `${origin}/${name}`,
      ),
    )
  })

  test('a page whose extension was turned off follows links normally', async ({
    extensionContext,
    extensionId,
    serviceWorker,
  }) => {
    await prepare(extensionContext, serviceWorker)
    const source = await extensionContext.newPage()
    await source.goto(`${origin}/list`)
    await expect(source.locator('[data-tabbin-link-capture]')).toHaveCount(1)
    await extensionsPage(extensionContext, async (page) =>
      page.evaluate(
        async (id) => chrome.management.setEnabled(id, false),
        extensionId,
      ),
    )
    await clickWithKey(source, '#after')
    await expect(source).toHaveURL(`${origin}/after`)
  })
})
