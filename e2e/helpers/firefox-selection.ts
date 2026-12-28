import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

import type { FirefoxExtensionSession } from '#firefox-extension-session'
import type { TestInfo } from '@playwright/test'
import { z } from 'zod'

import { readSavedTabsSnapshotInPage } from './extension'
import { expect } from './firefox-extension'
import { controls } from './firefox-keyboard'
import { seedFirefox } from './firefox-native'
import { createSelectionSeed, titles } from './selection'

export const route = 'app.html#/saved-tabs?mode=domain'
export const rows = '[data-testid="sortable-url-item"] a'
export const dialog = '[role="alertdialog"]'
export const button = (name: string) => `button::text=${name}`
export const box = (title: string) => `[aria-label="Select ${title}"]`
export const remove = button('Delete selected')
const checks = 'input[type=checkbox]:not([aria-hidden="true"]),[role=checkbox]'
const rank = z
  .looseObject({
    id: z.string(),
    sortOrder: z.number(),
    updatedAt: z.number(),
    groupId: z.string().optional(),
  })
  .transform(({ groupId, ...value }) =>
    groupId === undefined ? value : { ...value, groupId },
  )
const snapshot = z.object({
  categories: z.array(z.unknown()),
  groups: z.array(rank),
  collections: z.array(rank),
  memberships: z.array(z.looseObject({ urlId: z.string() })),
  urls: z.array(z.looseObject({ id: z.string(), title: z.string() })),
  revision: z.number(),
})
export const readSelectedData = async (s: FirefoxExtensionSession) =>
  snapshot.parse(
    await s.evaluate(`return (${readSavedTabsSnapshotInPage.toString()})()`),
  )
const modifiers = { control: '\uE009', meta: '\uE03D', shift: '\uE008' }
export const selection = (session: FirefoxExtensionSession) => {
  const ui = controls(session)
  const click = async (
    selector: string,
    modifier?: keyof typeof modifiers | 'middle',
  ) => {
    await ui.visible(selector)
    await ui.read(selector, 'el.scrollIntoView({block:"center"})')
    await expect
      .poll(async () =>
        ui.read(
          selector,
          `(()=>{
      const rect=el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))
    })()`,
        ),
      )
      .toBe(true)
    const origin = await ui.read(selector, 'el')
    const key =
      modifier && modifier !== 'middle' ? modifiers[modifier] : undefined
    const mouse = modifier === 'middle' ? 1 : 0
    await session.webdriver('/actions', {
      actions: [
        {
          type: 'pointer',
          id: 'select-mouse',
          parameters: { pointerType: 'mouse' },
          actions: [
            { type: 'pointerMove', origin, x: 0, y: 0, duration: 0 },
            { type: 'pointerDown', button: mouse },
            { type: 'pointerUp', button: mouse },
          ],
        },
        ...(key
          ? [
              {
                type: 'key',
                id: 'select-keyboard',
                actions: [
                  { type: 'keyDown', value: key },
                  { type: 'pause', duration: 0 },
                  { type: 'pause', duration: 0 },
                  { type: 'keyUp', value: key },
                ],
              },
            ]
          : []),
      ],
    })
  }
  const selected = async (expected: readonly string[]) => {
    await expect
      .poll(async () =>
        session.evaluate(
          `return Array.from(document.querySelectorAll(arguments[0])).filter(x=>x.checked || x.getAttribute("aria-checked")==="true").map(x=>x.getAttribute("aria-label").replace(/^Select /u,""))`,
          [checks],
        ),
      )
      .toEqual(expected)
    const text = `${expected.length} ${expected.length === 1 ? 'tab' : 'tabs'} selected`
    await expect
      .poll(async () =>
        session.evaluate(
          `return Array.from(document.querySelectorAll('output,[role="status"]')).some(el=>el.textContent.includes(arguments[0]) && el.checkVisibility())`,
          [text],
        ),
      )
      .toBe(true)
  }
  const count = async (n: number) =>
    expect
      .poll(async () =>
        session.evaluate(
          'return document.querySelectorAll(arguments[0]).length',
          [checks],
        ),
      )
      .toBe(n)
  const setup = async (confirm: boolean) => {
    await seedFirefox(session, createSelectionSeed(confirm))
    await session.navigate(route)
    await ui.texts(rows, [...titles])
    await count(0)
    await click(button('Select tabs'))
    await count(titles.length)
    await selected([])
    expect(await ui.read(button('Open selected'), 'el.disabled')).toBe(true)
    expect(await ui.read(button('Delete selected'), 'el.disabled')).toBe(true)
  }
  return { click, selected, count, setup, ui }
}

const axeRequire = createRequire(
  createRequire(import.meta.url).resolve('@axe-core/playwright'),
)
const axeSource = readFileSync(
  axeRequire.resolve('axe-core/axe.min.js'),
  'utf8',
)
const changeScheme = async (
  session: FirefoxExtensionSession,
  scheme: 'light' | 'dark',
) => {
  await session.webdriver('/moz/context', { context: 'chrome' })
  try {
    await session.evaluate(
      'Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override",arguments[0])',
      [scheme === 'light' ? 1 : 0],
    )
  } finally {
    await session.webdriver('/moz/context', { context: 'content' })
  }
  await session.webdriver('/refresh', {})
  await expect
    .poll(async () =>
      session.evaluate('return document.documentElement.className'),
    )
    .toBe(scheme)
  const { click } = selection(session)
  await click(button('Select tabs'))
  await click(box(titles[1]))
  await click(box(titles[4]))
}

export const checkContrast = async (
  session: FirefoxExtensionSession,
  info: TestInfo,
) => {
  const { click, ui } = selection(session)
  const check = async (scheme: 'light' | 'dark') => {
    await changeScheme(session, scheme)
    const audit = async (selector: string) =>
      session.evaluate(
        `
   ${axeSource}
   const container=document.querySelector(arguments[0])
   const button=Array.from(container.querySelectorAll('button')).find(b=>b.textContent.trim()==='Delete selected')
   return window.axe.run(container,{runOnly:{type:'rule',values:['color-contrast']}}).then(result=>{
    const examinedDelete=[...result.passes,...result.violations,...result.incomplete].filter(rule=>rule.id==='color-contrast').flatMap(r=>r.nodes).some(node=>node.target.length===1 && button.matches(node.target[0]))
    return {examinedDelete,violations:result.violations.map(r=>r.id),incomplete:result.incomplete.map(r=>r.id)}
   })`,
        [selector],
      )
    const toolbar = await audit('fieldset[aria-label="Saved tab selection"]')
    await click(remove)
    await ui.visible(dialog)
    await ui.read(
      dialog,
      'Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>undefined)))',
    )
    const confirmation = await audit(dialog)
    await click(`${dialog} button::text=Cancel`)
    return { scheme, toolbar, confirmation }
  }
  const reports = [await check('light'), await check('dark')]
  await info.attach('selection-color-contrast', {
    body: JSON.stringify(reports),
    contentType: 'application/json',
  })
  const pass = { examinedDelete: true, violations: [], incomplete: [] }
  expect(reports).toEqual(
    ['light', 'dark'].map((scheme) => ({
      scheme,
      toolbar: pass,
      confirmation: pass,
    })),
  )
  await changeScheme(session, 'light')
  const image = z
    .string()
    .parse(await session.webdriver('/moz/screenshot/full', undefined, 'GET'))
  await info.attach('cross-domain-selection', {
    body: Buffer.from(image, 'base64'),
    contentType: 'image/png',
  })
}
