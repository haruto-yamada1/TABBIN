import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import type { FirefoxExtensionSession } from '#firefox-extension-session'
import { z } from 'zod'

import { BackupEnvelopeV2Schema } from '@/contexts/backup/public-api'
import { createExamplePersistenceFixture } from '@/test/fixtures/persistenceBrowserFixtures'

import {
  createSyncFixture,
  importedSyncFixture,
  interceptNotifications,
} from './helpers/cross-context-sync'
import { createBaseSeed } from './helpers/extension'
import { test, expect } from './helpers/firefox-extension'
import { clickFirefox, seedFirefox } from './helpers/firefox-native'
import {
  selection,
  button,
  readSelectedData,
} from './helpers/firefox-selection'

const optionsRoute = 'app.html#/options'
const watch = async (
  session: FirefoxExtensionSession,
  mode: 'domain' | 'custom',
  hold: boolean,
) => {
  const { webdriver, navigate, evaluate } = session
  const { handle } = z
    .object({ handle: z.string() })
    .parse(await webdriver('/window/new', { type: 'tab' }))
  const activate = async () => webdriver('/window', { handle })
  await activate()
  await navigate(`app.html#/saved-tabs?mode=${mode}`)
  expect(await evaluate('return Boolean(window.__syncNotifications)')).toBe(
    hold,
  )
  const visible = async (text: string) =>
    evaluate(
      `return Array.from(document.querySelectorAll('a,h2,h3,span,button,div')).some(e=>e.textContent.trim()===arguments[0]&&e.checkVisibility()&&e.getBoundingClientRect().height>0)`,
      [text],
    )
  const expectHome = async (present: boolean) =>
    expect.poll(async () => visible('Example Home')).toBe(present)
  await expectHome(true)
  return { activate, expectHome, visible }
}

const deleteHome = async (session: FirefoxExtensionSession) => {
  expect(
    await session.evaluate(
      `return browser.runtime.sendMessage({action:'removeUrlFromStorage',url:'https://example.com/'})`,
    ),
  ).toEqual({ status: 'removed', removedCount: 1 })
}

const download = async (session: FirefoxExtensionSession) => {
  const { click, ui } = selection(session)
  await click(button('Export settings and tab data'))
  const preview = '[role="dialog"]'
  await ui.visible(preview)
  await expect
    .poll(async () =>
      ui.read(
        preview,
        'document.getElementById(el.getAttribute("aria-labelledby")).textContent',
      ),
    )
    .toBe('Export Preview')
  // The dialog moves during its entrance and grows as sections are enabled.
  // WebDriver's element click checks hit testing and scrolls the input itself.
  await ui.read(
    preview,
    'Promise.all(el.getAnimations({subtree:true}).map(animation=>animation.finished.catch(()=>undefined)))',
  )
  const choose = async (section: string, name: string) => {
    const input = `${preview} input[type="checkbox"][name="${section}"]`
    await expect
      .poll(async () => ui.read(input, 'el.labels[0]?.textContent.trim()'))
      .toBe(name)
    await expect
      .poll(async () => ui.read(input, 'el.matches(":enabled")'))
      .toBe(true)
    if (!(await ui.read(input, 'el.checked'))) {
      await clickFirefox(session, input)
    }
    await expect.poll(async () => ui.read(input, 'el.checked')).toBe(true)
  }
  await choose('savedTabs', 'Saved tabs')
  await choose('userSettings', 'Settings')
  await choose('aiChat', 'AI chat history')
  await choose('analyticsViews', 'Analytics views')
  await click(button('Download JSON backup'))
  const files = async () =>
    (await readdir(session.downloads)).filter((name) => name.endsWith('.json'))
  await expect.poll(files).toHaveLength(1)
  const [name] = await files()
  if (!name) {
    throw new Error('Backup not downloaded')
  }
  const backup = BackupEnvelopeV2Schema.parse(
    JSON.parse(await readFile(path.join(session.downloads, name), 'utf8')),
  )
  return importedSyncFixture(backup)
}

const importFile = async (
  session: FirefoxExtensionSession,
  backup: ReturnType<typeof importedSyncFixture>,
) => {
  const { ui, click } = selection(session)
  const filename = path.join(session.downloads, 'cross-context-backup.json')
  await writeFile(filename, JSON.stringify(backup))
  await click(button('Import settings and tab data'))
  const key = 'element-6066-11e4-a52e-4f735466cecf'
  const element = z.object({ [key]: z.string() }).parse(
    await session.webdriver('/element', {
      using: 'css selector',
      value: '[data-testid="hidden-file-input"]',
    }),
  )
  await session.webdriver(`/element/${element[key]}/value`, { text: filename })
  const confirm = button('Confirm Import')
  await click(confirm)
  await expect
    .poll(async () => ui.read(confirm, 'el.checkVisibility()'))
    .not.toBe(true)
  await expect
    .poll(async () => (await readSelectedData(session)).urls)
    .toMatchObject([{ title: 'Imported Home' }])
}

const sync = async (session: FirefoxExtensionSession, hold: boolean) => {
  const { evaluate, webdriver } = session
  const options = await webdriver('/window', undefined, 'GET')
  await seedFirefox(session, createSyncFixture())
  await session.navigate(optionsRoute)
  await evaluate(
    `window.__syncEvents=[];const channel=new BroadcastChannel('tabbin:persistence-change:v1');channel.addEventListener('message',e=>window.__syncEvents.push(e.data))`,
  )
  const domain = await watch(session, 'domain', hold)
  const custom = await watch(session, 'custom', hold)
  const activateOptions = async () => webdriver('/window', { handle: options })
  await activateOptions()
  const backup = await download(session)
  await deleteHome(session)
  const deleted = await readSelectedData(session)
  if (!hold) {
    await domain.activate()
    await domain.expectHome(false)
    await custom.activate()
    await custom.expectHome(false)
    await activateOptions()
  }
  await importFile(session, backup)
  const committed = await readSelectedData(session)
  const check = async (consumer: typeof domain, name: string) => {
    await consumer.activate()
    if (hold) {
      await expect
        .poll(async () =>
          evaluate('return window.__syncNotifications.relevantRevisions()'),
        )
        .toEqual(expect.arrayContaining([deleted.revision, committed.revision]))
      await evaluate('window.__syncNotifications.deliverReversedTwice()')
    }
    await expect.poll(async () => consumer.visible('Imported Home')).toBe(true)
    await expect.poll(async () => consumer.visible(name)).toBe(true)
  }
  await check(domain, 'After category')
  await check(custom, 'Imported project')
  await activateOptions()
  expect(await readSelectedData(session)).toEqual(committed)
  const events = z
    .array(
      z.strictObject({
        changeId: z.string(),
        revision: z.number(),
        scopes: z.array(z.unknown()),
      }),
    )
    .parse(await evaluate('return window.__syncEvents'))
  expect(JSON.stringify(events)).not.toContain('example.com')
  expect(JSON.stringify(events)).not.toContain('Imported Home')
  return events.length
}

test('Firefox open Saved Tabs views follow background delete and Options import without reload', async ({
  firefoxNativeSession: session,
}) => {
  expect(await sync(session, false)).toBeGreaterThan(0)
})

test.describe('controlled change delivery', () => {
  test.use({ firefoxAppProbe: { install: interceptNotifications } })

  test('Firefox focus repairs a missed persistence notification without reload', async ({
    firefoxNativeSession: session,
  }) => {
    const { evaluate } = session
    await session.navigate(optionsRoute)
    await seedFirefox(session, {
      persistence: createExamplePersistenceFixture(1),
      storage: createBaseSeed(),
    })
    // Switching WebDriver windows would focus the consumer and trigger
    // the recovery we are trying to observe. Send from the background tab.
    await evaluate(`
      const channel = new BroadcastChannel('test:delete-home')
      window.__deleteChannel = channel
      channel.onmessage = async () => {
        const result = await browser.runtime.sendMessage({action:'removeUrlFromStorage',url:'https://example.com/'})
        channel.postMessage(result)
        channel.close()
      }`)
    const domain = await watch(session, 'domain', true)
    expect(
      await evaluate(`return new Promise(resolve=>{
      const channel=new BroadcastChannel('test:delete-home')
      channel.onmessage=({data})=>{channel.close();resolve(data)}
      channel.postMessage('delete')
    })`),
    ).toEqual({ status: 'removed', removedCount: 1 })
    await expect
      .poll(async () => evaluate('return window.__syncNotifications.queued()'))
      .toBeGreaterThan(0)
    await domain.expectHome(true)
    await evaluate('window.dispatchEvent(new Event("focus"))')
    await domain.expectHome(false)
    await evaluate('window.__syncNotifications.deliverReversedTwice()')
    await domain.expectHome(false)
  })

  test('Firefox reversed duplicate deliveries converge to the imported projection', async ({
    firefoxNativeSession: session,
  }) => {
    expect(await sync(session, true)).toBeGreaterThan(0)
  })
})
