import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { chromium, expect, test } from '@playwright/test'
import type { BrowserContext, Worker } from '@playwright/test'

const extensionPath =
  process.env.TABBIN_E2E_EXTENSION_PATH ??
  path.join(process.cwd(), '.output', 'chrome-mv3')

const launchProfile = async (profile: string, extension: string) =>
  chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    args: [
      '--enable-unsafe-extension-debugging',
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
  })

const getWorker = async (context: BrowserContext) =>
  context.serviceWorkers()[0] ??
  context.waitForEvent('serviceworker', { timeout: 10_000 })

const prepareStartupHarness = async (extension: string): Promise<void> => {
  await cp(extensionPath, extension, { recursive: true })
  const backgroundPath = path.join(extension, 'background.js')
  const background = await readFile(backgroundPath, 'utf8')

  // Chromium installs command-line extensions again on each launch. Capture
  // the production listener so the relaunched test profile can invoke it
  // independently of that installation event.
  await writeFile(
    backgroundPath,
    `(() => {
      const startup = chrome.runtime.onStartup;
      const addListener = startup.addListener.bind(startup);
      startup.addListener = (listener) => {
        globalThis.runTabbinStartupForTest = listener;
        addListener(listener);
      };
    })();\n${background}`,
  )
}

const readSettings = async (worker: Worker) =>
  worker.evaluate(async () => {
    const { userSettings } = await chrome.storage.local.get('userSettings')
    return userSettings
  })

const runStartup = async (worker: Worker) =>
  worker.evaluate(async () => {
    const callback: unknown = Reflect.get(globalThis, 'runTabbinStartupForTest')
    if (typeof callback !== 'function') {
      throw new TypeError('Background did not register the startup listener')
    }
    await Reflect.apply(callback, undefined, [])
  })

const readTabState = async (worker: Worker) =>
  worker.evaluate(async () => {
    const savedUrl = chrome.runtime.getURL('app.html#/saved-tabs')
    const tabs = await chrome.tabs.query({ currentWindow: true })
    return {
      activeUrl: tabs.find((tab) => tab.active)?.url,
      savedTabs: tabs
        .filter((tab) => tab.url?.startsWith(savedUrl))
        .map(({ active, pinned }) => ({ active, pinned })),
    }
  })

const closeSavedTabs = async (worker: Worker) =>
  worker.evaluate(async () => {
    const savedUrl = chrome.runtime.getURL('app.html#/saved-tabs')
    const tabs = await chrome.tabs.query({})
    await chrome.tabs.remove(
      tabs.flatMap(({ id, url }) =>
        id !== undefined && url?.startsWith(savedUrl) ? [id] : [],
      ),
    )
  })

test('Chromium reads saved startup settings in a relaunched browser profile', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'tabbin-startup-e2e-'))
  const extension = path.join(root, 'extension')
  const profile = path.join(root, 'profile')
  let context: BrowserContext | undefined
  try {
    await prepareStartupHarness(extension)
    context = await launchProfile(profile, extension)
    const initialWorker = await getWorker(context)
    await expect
      .poll(async () => readTabState(initialWorker))
      .toMatchObject({ savedTabs: [{ active: true, pinned: false }] })
    await expect
      .poll(async () => readSettings(initialWorker))
      .toMatchObject({ startupPageMode: 'off', pinStartupPage: false })

    const optionsUrl = new URL('app.html#/options', initialWorker.url()).href
    const options = await context.newPage()
    await options.goto(optionsUrl)
    const mode = options.getByRole('combobox', {
      name: 'When the browser starts',
    })
    const pin = options.getByRole('checkbox', {
      name: 'Pin tabs opened at startup',
    })
    await expect(mode).toHaveValue('off')
    await mode.selectOption('background')
    await pin.check()
    await expect
      .poll(async () => readSettings(initialWorker))
      .toMatchObject({ startupPageMode: 'background', pinStartupPage: true })
    await context.close()

    context = await launchProfile(profile, extension)
    const worker = await getWorker(context)
    await expect
      .poll(async () => readTabState(worker))
      .toMatchObject({ savedTabs: [{ active: true, pinned: false }] })

    const work = await context.newPage()
    const workUrl = 'data:text/html,<title>Work tab</title>'
    await work.goto(workUrl)
    await work.bringToFront()
    await closeSavedTabs(worker)

    await runStartup(worker)
    await expect
      .poll(async () => readTabState(worker))
      .toEqual({
        activeUrl: workUrl,
        savedTabs: [{ active: false, pinned: true }],
      })

    const reopenedOptions = await context.newPage()
    await reopenedOptions.goto(optionsUrl)
    const reopenedMode = reopenedOptions.getByRole('combobox', {
      name: 'When the browser starts',
    })
    await expect(reopenedMode).toHaveValue('background')
    await reopenedMode.selectOption('off')
    await expect
      .poll(async () => readSettings(worker))
      .toMatchObject({ startupPageMode: 'off', pinStartupPage: true })
    await work.bringToFront()
    await runStartup(worker)
    expect(await readTabState(worker)).toEqual({
      activeUrl: workUrl,
      savedTabs: [{ active: false, pinned: true }],
    })

    await reopenedMode.selectOption('foreground')
    const reopenedPin = reopenedOptions.getByRole('checkbox', {
      name: 'Pin tabs opened at startup',
    })
    await reopenedPin.uncheck()
    await expect
      .poll(async () => readSettings(worker))
      .toMatchObject({ startupPageMode: 'foreground', pinStartupPage: false })
    await work.bringToFront()
    await runStartup(worker)
    await expect
      .poll(async () => readTabState(worker))
      .toMatchObject({ savedTabs: [{ active: true, pinned: true }] })
  } finally {
    await context?.close()
    await rm(root, { recursive: true, force: true })
  }
})
