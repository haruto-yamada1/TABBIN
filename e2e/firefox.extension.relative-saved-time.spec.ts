import { writeFile } from 'node:fs/promises'

import type { FirefoxExtensionSession } from '#firefox-extension-session'
import type { TestInfo } from '@playwright/test'
import { z } from 'zod'

import { createExamplePersistenceFixture } from '@/test/fixtures/persistenceBrowserFixtures'

import { createBaseSeed, defaultUserSettings } from './helpers/extension'
import { expect, test } from './helpers/firefox-extension'
import { clickFirefox, seedFirefox } from './helpers/firefox-native'

const parent = '#show-saved-time'
const child = '#show-relative-saved-time'
const view = 'app.html#/saved-tabs?mode=domain'
const options = 'app.html#/options'

const capture = async (
  session: FirefoxExtensionSession,
  info: TestInfo,
  name: string,
) => {
  const base64 = z
    .string()
    .parse(await session.webdriver('/screenshot', undefined, 'GET'))
  await writeFile(info.outputPath(name), Buffer.from(base64, 'base64'))
}

const toggleTime = async (
  session: FirefoxExtensionSession,
  selector: string,
  checked: boolean,
) => {
  const state = async () =>
    session.evaluate(
      `return document.querySelector(arguments[0])?.getAttribute('aria-checked')`,
      [selector],
    )
  await expect
    .poll(async () =>
      session.evaluate(
        'return document.querySelector(arguments[0])?.disabled',
        [selector],
      ),
    )
    .toBe(false)
  if ((await state()) !== String(checked)) {
    await clickFirefox(session, selector)
  }
  await expect.poll(state).toBe(String(checked))
}

const readOptions = async (session: FirefoxExtensionSession) =>
  session.evaluate(
    `
 const field=(selector)=>{
  const box=document.querySelector(selector)
  if(!box || box.getAttribute('role')!=='checkbox')return null
  return {label:box.labels?.[0]?.innerText ?? document.querySelector('label[for="'+box.id+'"]')?.innerText,checked:box.getAttribute('aria-checked'),disabled:box.disabled}
 }
 return [field(arguments[0]),field(arguments[1])]
`,
    [parent, child],
  )

const rowTime = async (session: FirefoxExtensionSession, text: string) =>
  session.evaluate(
    `
 const row=Array.from(document.links).find(link=>link.textContent.includes('Example Home'))?.closest('li,[role="listitem"]')
 if(!row?.checkVisibility())return null
 const display=Array.from(row.querySelectorAll('*')).find(item=>item.childElementCount===0&&item.textContent.trim()===arguments[0]&&item.checkVisibility())
 return {visible:!!display,title:display?.title??''}
`,
    [text],
  )

const verifyCombination = async (
  session: FirefoxExtensionSession,
  info: TestInfo,
  absolute: string,
  showSavedTime: boolean,
  showRelativeSavedTime: boolean,
) => {
  await toggleTime(session, parent, showSavedTime)
  if (showSavedTime) {
    await toggleTime(session, child, showRelativeSavedTime)
  }
  await expect
    .poll(async () =>
      session.evaluate(
        `return browser.storage.local.get('userSettings').then(({userSettings:s})=>[s.showSavedTime,s.showRelativeSavedTime])`,
      ),
    )
    .toEqual([showSavedTime, showRelativeSavedTime])
  await session.webdriver('/refresh', {})
  await expect
    .poll(async () => readOptions(session))
    .toEqual([
      {
        label: 'Show saved time',
        checked: String(showSavedTime),
        disabled: false,
      },
      {
        label: 'Show relative saved time',
        checked: String(showRelativeSavedTime),
        disabled: !showSavedTime,
      },
    ])
  if (showSavedTime && showRelativeSavedTime) {
    await session.evaluate(
      'document.querySelector(arguments[0]).scrollIntoView()',
      [child],
    )
    await capture(session, info, 'relative-saved-time-options-en.png')
  }
  await session.navigate(view)
  const relative = '5 minutes ago'
  if (showSavedTime) {
    await expect
      .poll(async () =>
        rowTime(session, showRelativeSavedTime ? relative : absolute),
      )
      .toMatchObject({
        visible: true,
        ...(showRelativeSavedTime ? { title: absolute } : {}),
      })
  } else {
    await expect
      .poll(async () => rowTime(session, relative))
      .toMatchObject({ visible: false })
    await expect
      .poll(async () => rowTime(session, absolute))
      .toMatchObject({ visible: false })
  }
  await session.navigate(options)
}

test('Firefox saved time options persist all combinations and localize relative timestamps', async ({
  firefoxNativeSession: session,
}, info) => {
  const { evaluate } = session
  // Keep the saved timestamp within the same minute for the entire bounded scenario.
  const savedAt =
    z.number().parse(await evaluate('return Date.now()')) - 5 * 60_000
  await seedFirefox(session, {
    persistence: createExamplePersistenceFixture(savedAt),
    storage: createBaseSeed({
      userSettings: { ...defaultUserSettings, showRelativeSavedTime: false },
    }),
  })
  await session.navigate(options)
  const absolute = z.string().parse(
    await evaluate(
      `
 const d=new Date(arguments[0])
 const pad=n=>String(n).padStart(2,'0')
 return [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('/')+' '+[d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join(':')`,
      [savedAt],
    ),
  )
  await verifyCombination(session, info, absolute, false, false)
  await verifyCombination(session, info, absolute, true, false)
  await verifyCombination(session, info, absolute, true, true)
  await verifyCombination(session, info, absolute, false, true)
  await toggleTime(session, parent, true)
  await expect
    .poll(async () => readOptions(session))
    .toMatchObject([{}, { checked: 'true', disabled: false }])
  await expect
    .poll(async () =>
      evaluate(
        'return browser.storage.local.get("userSettings").then(s=>s.userSettings.showSavedTime)',
      ),
    )
    .toBe(true)
  await evaluate(
    `return browser.storage.local.get('userSettings').then(({userSettings})=>browser.storage.local.set({userSettings:{...userSettings,language:'ja'}}))`,
  )
  await session.webdriver('/refresh', {})
  await expect
    .poll(async () => readOptions(session))
    .toMatchObject([{}, { label: '保存日時を相対表示する', checked: 'true' }])
  await session.navigate(view)
  await expect
    .poll(async () => rowTime(session, '5 分前'))
    .toEqual({ visible: true, title: absolute })
  await capture(session, info, 'relative-saved-time-tabs-ja.png')
})
