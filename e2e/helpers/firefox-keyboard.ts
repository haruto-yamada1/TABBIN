import type { FirefoxExtensionSession } from '#firefox-extension-session'
import { expect } from '@playwright/test'
import { z } from 'zod'

import { readSavedTabsSnapshotInPage } from './extension'

const keyCodes = {
  Tab: '\uE004',
  Enter: '\uE006',
  Space: '\uE00D',
  Escape: '\uE00C',
  ArrowLeft: '\uE012',
  ArrowUp: '\uE013',
  ArrowDown: '\uE015',
  Shift: '\uE008',
}

export const press = async (
  session: FirefoxExtensionSession,
  key: keyof typeof keyCodes,
  shift = false,
) => {
  const keys = shift ? [keyCodes.Shift, keyCodes[key]] : [keyCodes[key]]
  await session.webdriver('/actions', {
    actions: [
      {
        type: 'key',
        id: 'dnd-keys',
        actions: [
          ...keys.map((value) => ({ type: 'keyDown', value })),
          ...keys.toReversed().map((value) => ({ type: 'keyUp', value })),
        ],
      },
    ],
  })
}

const ordered = z.object({ sortOrder: z.number(), name: z.string() })
const state = z.object({
  memberships: z.array(
    z.object({
      collectionId: z.string(),
      urlId: z.string(),
      sortOrder: z.number(),
      categoryId: z.string().optional(),
      notes: z.string().optional(),
    }),
  ),
  groups: z.array(ordered),
  categories: z.array(ordered),
})
export const readOrder = async (session: FirefoxExtensionSession) =>
  state.parse(
    await session.evaluate(
      `return (${readSavedTabsSnapshotInPage.toString()})()`,
    ),
  )

// Look up the live node on every poll: a re-render may have replaced a handle.
export const controls = (session: FirefoxExtensionSession) => {
  const { evaluate } = session
  const read = async (selector: string, expression: string) =>
    evaluate(
      `
 const [css, text] = arguments[0].split('::text=')
 const el=Array.from(document.querySelectorAll(css)).find(item=>!text || item.textContent.trim()===text || Array.from(item.querySelectorAll('h2,h3')).some(heading=>heading.textContent.trim()===text))
 return el ? (${expression}) : null`,
      [selector],
    )
  const focus = async (selector: string) =>
    expect
      .poll(async () => read(selector, 'el===document.activeElement'))
      .toBe(true)
  const tabTo = async (selector: string) => {
    await expect
      .poll(async () => read(selector, 'el.checkVisibility()'))
      .toBe(true)
    const advance = async (left: number): Promise<void> => {
      const direction = await read(
        selector,
        'el===document.activeElement ? 0 : (document.activeElement.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING) ? -1 : 1',
      )
      if (direction === 0 || left === 0) {
        return
      }
      await press(session, 'Tab', direction === -1)
      await advance(left - 1)
    }
    await advance(100)
    await focus(selector)
  }
  const announcement = async (text: string) =>
    expect
      .poll(async () =>
        evaluate(
          `return Array.from(document.querySelectorAll('[role="status"][aria-live="assertive"]'),e=>e.textContent).join(' ')`,
        ),
      )
      .toContain(text)
  const start = async (selector: string, key: 'Space' | 'Enter') => {
    await press(session, key)
    await expect
      .poll(async () => read(selector, 'el.getAttribute("aria-pressed")'))
      .toBe('true')
    await evaluate('return new Promise(resolve=>setTimeout(resolve,0))')
    await announcement(' is over ')
  }
  const restored = async (selector: string) => {
    await focus(selector)
    await evaluate(
      'return new Promise(resolve=>requestAnimationFrame(()=>resolve()))',
    )
    await focus(selector)
  }
  const instructions = async (selector: string) => {
    const description = await read(
      selector,
      `(el.getAttribute('aria-describedby') ?? '').split(/\\s+/u).map(id=>document.getElementById(id)?.textContent??'').join(' ')`,
    )
    expect(description).toMatch(/space/iu)
    expect(description).toMatch(/enter/iu)
    expect(description).toMatch(/arrow/iu)
    expect(description).toMatch(/escape/iu)
  }
  const texts = async (selector: string, expected: string[]) =>
    expect
      .poll(async () =>
        evaluate(
          'return Array.from(document.querySelectorAll(arguments[0]),e=>e.textContent.trim())',
          [selector],
        ),
      )
      .toEqual(expected)
  const attribute = async (selector: string, key: string) =>
    read(selector, `el.getAttribute(${JSON.stringify(key)})`)
  const drop = async (selector: string, value: string) =>
    expect.poll(async () => attribute(selector, 'data-drop-state')).toBe(value)
  const outline = async (selector: string, style: string) =>
    expect
      .poll(async () => read(selector, 'getComputedStyle(el).outlineStyle'))
      .toBe(style)
  const visible = async (selector: string) =>
    expect.poll(async () => read(selector, 'el.checkVisibility()')).toBe(true)
  return {
    attribute,
    read,
    visible,
    tabTo,
    instructions,
    announcement,
    start,
    restored,
    texts,
    drop,
    outline,
  }
}
