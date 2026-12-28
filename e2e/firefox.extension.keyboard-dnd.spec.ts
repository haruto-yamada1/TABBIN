import type { FirefoxExtensionSession } from '#firefox-extension-session'
import type { TestInfo } from '@playwright/test'
import { z } from 'zod'

import { expect, test } from './helpers/firefox-extension'
import { controls, press, readOrder } from './helpers/firefox-keyboard'
import { seedFirefox } from './helpers/firefox-native'
import {
  createSeed,
  createTransferSeed,
  createParentCategorySeed,
  readKeyboardState,
} from './helpers/keyboard-dnd'

const capture = async (
  session: FirefoxExtensionSession,
  info: TestInfo,
  name: string,
) => {
  const encoded = z
    .string()
    .parse(await session.webdriver('/moz/screenshot/full', undefined, 'GET'))
  await info.attach(name, {
    body: Buffer.from(encoded, 'base64'),
    contentType: 'image/png',
  })
}

const verifyCategories = async (
  session: FirefoxExtensionSession,
  info: TestInfo,
  kind: 'custom' | 'parent' | 'child',
) => {
  const parent = kind === 'parent'
  const custom = kind === 'custom'
  const mode = custom ? 'custom' : 'domain'
  const ui = controls(session)
  const initial = ['Alpha', 'Beta']
  const reversed = initial.toReversed()
  const headings = {
    parent: '[data-testid="card-group-title"] h2',
    child: '[data-testid="sortable-category-section"] h3',
    custom: 'h3',
  }[kind]
  const handle = parent
    ? '[role="button"]:has(h2),button:has(h2)::text=Alpha'
    : '[aria-label=\'Drag to reorder category "Alpha"\']'
  const container = parent
    ? '[data-saved-tabs-scroll-target="parent"]'
    : '[data-testid="sortable-category-section"]'
  const from = custom
    ? '[data-drop-state][data-category="Alpha"]'
    : `${container}::text=Alpha`
  const to = custom
    ? '[data-drop-state][data-category="Beta"]'
    : `${container}::text=Beta`
  const cancel = '[aria-label="Cancel parent category reordering"]'
  const confirm = '[aria-label="Confirm parent category reordering"]'
  const readSaved = async () => {
    const snapshot = await readOrder(session)
    return (parent ? snapshot.groups : snapshot.categories)
      .toSorted((a, b) => a.sortOrder - b.sortOrder)
      .map((x) => x.name)
  }
  const hidden = async () =>
    expect
      .poll(async () => ui.read(confirm, 'el.checkVisibility()'))
      .not.toBe(true)
  await seedFirefox(
    session,
    parent ? createParentCategorySeed() : createSeed(mode, true),
  )
  await session.navigate(`app.html#/saved-tabs?mode=${mode}`)
  await ui.texts(headings, initial)
  await ui.tabTo(handle)
  await ui.instructions(handle)
  await ui.start(handle, 'Space')
  await ui.announcement('Alpha')
  await ui.drop(from, 'source')
  await ui.drop(to, 'available')
  await ui.outline(to, 'dashed')
  await press(session, 'ArrowDown')
  await ui.announcement('Beta')
  await ui.drop(to, 'over')
  await ui.outline(to, 'solid')
  await press(session, 'Escape')
  await ui.drop(to, 'idle')
  await ui.texts(headings, initial)
  await ui.restored(handle)
  await hidden()
  expect(await readSaved()).toEqual(initial)
  await ui.start(handle, 'Enter')
  await press(session, 'ArrowDown')
  await ui.announcement('Beta')
  await press(session, 'Enter')
  await ui.texts(headings, reversed)
  if (!custom) {
    await ui.restored(handle)
    expect(await readSaved()).toEqual(initial)
    await capture(session, info, 'domain-keyboard-category-preview')
    await ui.tabTo(cancel)
    await press(session, 'Enter')
    await ui.texts(headings, initial)
    await hidden()
    await ui.tabTo(handle)
    await ui.start(handle, 'Space')
    await press(session, 'ArrowDown')
    await ui.announcement('Beta')
    await press(session, 'Space')
    await ui.texts(headings, reversed)
    await ui.restored(handle)
    await ui.tabTo(confirm)
    await press(session, 'Enter')
    await hidden()
  }
  await expect.poll(readSaved).toEqual(reversed)
  await session.webdriver('/refresh', {})
  await ui.texts(headings, reversed)
  return readSaved()
}

test.afterEach(async ({ firefoxNativeSession: session }, info) => {
  if (info.status !== info.expectedStatus) {
    const state = await session.evaluate(
      `return (${readKeyboardState.toString()})()`,
    )
    await info.attach('final-keyboard-state', {
      body: JSON.stringify(state),
      contentType: 'application/json',
    })
  }
})

for (const mode of ['domain', 'custom'] as const) {
  const row = mode === 'domain' ? 'sortable-url-item' : 'project-url-item'
  const collectionId = mode === 'domain' ? 'domain-a' : 'project-a'

  test(`${mode} URL keyboard order survives cancellation, drop and reload`, async ({
    firefoxNativeSession: session,
  }, info) => {
    const ui = controls(session)
    const titles = ['First saved tab', 'Second saved tab']
    const handle = '[aria-label=\'Drag to reorder tab "First saved tab"\']'
    const links = `[data-testid="${row}"] a`
    const saved = async () =>
      (await readOrder(session)).memberships
        .filter((m) => m.collectionId === collectionId)
        .toSorted((a, b) => a.sortOrder - b.sortOrder)
        .map((m) => m.urlId)
    await seedFirefox(session, createSeed(mode))
    await session.navigate(`app.html#/saved-tabs?mode=${mode}`)
    await ui.texts(links, titles)
    await ui.tabTo(handle)
    await ui.instructions(handle)
    await ui.start(handle, 'Space')
    await ui.announcement('First saved tab')
    await press(session, 'ArrowDown')
    await ui.announcement('Second saved tab')
    await press(session, 'Escape')
    await ui.restored(handle)
    await ui.texts(links, titles)
    expect(await saved()).toEqual(['url-0', 'url-1'])
    await ui.start(handle, 'Enter')
    await ui.announcement('First saved tab')
    await press(session, 'ArrowDown')
    await ui.announcement('Second saved tab')
    await press(session, 'Enter')
    await ui.texts(links, titles.toReversed())
    await ui.restored(handle)
    await expect.poll(saved).toEqual(['url-1', 'url-0'])
    await session.webdriver('/refresh', {})
    await ui.texts(links, titles.toReversed())
    await capture(session, info, `${mode}-keyboard-url-order`)
  })
}
for (const kind of ['parent', 'child'] as const) {
  test(`domain ${kind} category keyboard preview can be canceled and saved`, async ({
    firefoxNativeSession: session,
  }, info) => {
    expect(await verifyCategories(session, info, kind)).toEqual([
      'Beta',
      'Alpha',
    ])
  })
}

test('custom category keyboard order survives cancellation and reload', async ({
  firefoxNativeSession: session,
}, info) => {
  expect(await verifyCategories(session, info, 'custom')).toEqual([
    'Beta',
    'Alpha',
  ])
})

const verifyTransfer = async (session: FirefoxExtensionSession) => {
  const ui = controls(session)
  const title = 'Transfer saved tab'
  const handle = `[aria-label='Drag to reorder tab "${title}"']`
  const row = '[data-testid="project-url-item"]'
  const archive = '[aria-label="Category: Archive"]'
  const uncategorized = '#uncategorized-transfer-source'
  const target = 'h2,h3,[role="heading"]::text=Target project'
  const sourceId = 'transfer-source'
  const notes = 'Keep this note across keyboard moves'
  const membership = async () =>
    (await readOrder(session)).memberships
      .filter((m) => m.urlId === 'transfer-url')
      .map((m) => ({
        collectionId: m.collectionId,
        categoryId: m.categoryId ?? null,
        notes: m.notes,
      }))
  const bounds = async (selector: string) =>
    z
      .object({ x: z.number(), y: z.number() })
      .parse(await ui.read(selector, 'el.getBoundingClientRect().toJSON()'))
  const move = async (direction: 'archive' | 'uncategorized' | 'target') => {
    const before = await membership()
    await ui.tabTo(handle)
    await ui.start(handle, 'Space')
    await expect
      .poll(async () => ui.attribute(archive, 'data-drop-state'))
      .toMatch(/available|over/)
    await expect
      .poll(async () => ui.read(archive, 'getComputedStyle(el).outlineStyle'))
      .toMatch(/dashed|solid/)
    if (direction === 'archive') {
      await press(session, 'ArrowLeft')
      await ui.announcement('Uncategorized tabs')
      await ui.drop(uncategorized, 'over')
      await press(session, 'ArrowUp')
      await ui.announcement('Archive')
      await ui.drop(archive, 'over')
      await ui.outline(archive, 'solid')
    } else {
      await press(session, 'ArrowDown')
      await ui.announcement(
        direction === 'target' ? 'Target project' : 'Uncategorized tabs',
      )
      if (direction === 'uncategorized') {
        await ui.drop(uncategorized, 'over')
      }
    }
    await press(session, 'Enter')
    const collectionId = direction === 'target' ? 'transfer-target' : sourceId
    await expect.poll(membership).toEqual([
      {
        collectionId,
        categoryId: direction === 'archive' ? 'transfer-source:archive' : null,
        notes,
      },
    ])
    if (direction === 'target') {
      const undo = 'button::text=Undo'
      await ui.visible(undo)
      await ui.read(undo, 'el.click()')
      await expect.poll(membership).toEqual(before)
      await expect
        .poll(async () => ui.attribute(row, 'data-project-id'))
        .toBe(sourceId)
    }
    await session.webdriver('/refresh', {})
    await expect
      .poll(async () => ui.attribute(row, 'data-project-id'))
      .toBe(sourceId)
  }
  await seedFirefox(session, createTransferSeed())
  await session.navigate('app.html#/saved-tabs?mode=custom')
  await ui.visible(`${archive} [data-testid="empty-state"]`)
  expect((await bounds(archive)).x).toBeLessThan((await bounds(row)).x)
  expect((await bounds(archive)).y).toBeLessThan(
    (await bounds(uncategorized)).y,
  )
  await move('archive')
  await ui.visible(`${archive} a::text=${title}`)
  expect((await bounds(uncategorized)).y).toBeGreaterThan((await bounds(row)).y)
  await move('uncategorized')
  await ui.visible(`${uncategorized} a::text=${title}`)
  expect((await bounds(target)).y).toBeGreaterThan((await bounds(row)).y)
  await move('target')
  await expect
    .poll(async () =>
      session.evaluate(
        'return Array.from(document.links).filter(a=>a.textContent.trim()===arguments[0]).length',
        [title],
      ),
    )
    .toBe(1)
  return membership()
}

test('custom URL keyboard moves through an empty category, uncategorized area, and another project', async ({
  firefoxNativeSession: session,
}) => {
  expect(await verifyTransfer(session)).toEqual([
    {
      collectionId: 'transfer-source',
      categoryId: null,
      notes: 'Keep this note across keyboard moves',
    },
  ])
})
