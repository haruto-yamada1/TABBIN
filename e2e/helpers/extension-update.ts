import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import type { BrowserContext, Page, Worker } from '@playwright/test'
import { z } from 'zod'

import { expect } from './extension'

export const extensionsPage = async <T>(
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
export const allowUnpackedReload = async (context: BrowserContext) =>
  extensionsPage(context, async (page) =>
    page.evaluate(async () => {
      // Private to chrome://extensions, so @types/chrome does not declare it.
      const owner: unknown = Reflect.get(chrome, 'developerPrivate')
      const update: unknown =
        typeof owner === 'object' && owner !== null
          ? Reflect.get(owner, 'updateProfileConfiguration')
          : undefined
      if (typeof update !== 'function') {
        throw new TypeError('The developer mode setting is unavailable.')
      }
      await Reflect.apply(update, owner, [{ inDeveloperMode: true }])
    }),
  )

const manifestSchema = z.object({ version: z.string() }).loose()

/** Raises the version in the disposable copy, then reloads it from disk. */
export const updateExtension = async (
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
