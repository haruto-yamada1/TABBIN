import { expect, test } from './helpers/firefox-extension'
import { press } from './helpers/firefox-keyboard'
import { withLocalPage } from './helpers/firefox-local-server'
import { typeFirefox, seedFirefox } from './helpers/firefox-native'
import {
  box,
  button,
  checkContrast,
  dialog,
  readSelectedData,
  remove,
  rows,
  route,
  selection,
} from './helpers/firefox-selection'
import {
  titles,
  createOpeningSelectionSeed,
  selectionSnapshotRestorationContent,
} from './helpers/selection'

const primary = process.platform === 'darwin' ? 'meta' : 'control'

test('Firefox domain selection follows rendered ranges and restores one bulk deletion', async ({
  firefoxNativeSession: session,
}, info) => {
  const { setup, click, ui, selected } = selection(session)
  await setup(true)
  const read = async () => readSelectedData(session)
  const original = await read()
  await click(box(titles[1]))
  await click(box(titles[4]), 'shift')
  await selected(titles.slice(1, 5))
  await click(box(titles[2]), primary)
  await click(box(titles[3]), 'meta')
  await selected([titles[1], titles[4]])
  const link = `a::text=${titles[5]}`
  await click(link)
  await selected([titles[1], titles[4], titles[5]])
  await click(link, primary)
  await selected([titles[1], titles[4]])
  await click(`a::text=${titles[2]}`, 'middle')
  await selected([titles[1], titles[4]])
  expect(
    await session.evaluate(
      'return browser.tabs.query({}).then(tabs=>tabs.filter(t=>t.url.startsWith("https://")).length)',
    ),
  ).toBe(0)
  await checkContrast(session, info)
  await click(remove)
  await ui.visible(dialog)
  await expect
    .poll(async () =>
      ui.read(
        dialog,
        'document.getElementById(el.getAttribute("aria-labelledby")).textContent',
      ),
    )
    .toBe('Delete 2 selected tabs?')
  expect(
    await ui.read(
      dialog,
      'document.getElementById(el.getAttribute("aria-describedby")).textContent',
    ),
  ).toBe(
    'The selected tabs and matching Custom entries will be deleted. You can undo this deletion.',
  )
  await click(`${dialog} button::text=Cancel`)
  await expect
    .poll(async () =>
      session.evaluate(
        'return document.querySelectorAll(arguments[0]).length',
        [dialog],
      ),
    )
    .toBe(0)
  await selected([titles[1], titles[4]])
  expect(await read()).toEqual(original)
  await click(remove)
  await click(`${dialog} button::text=Delete selected`)
  const removed = new Set(['alpha-loose', 'bravo-guide'])
  await expect
    .poll(async () => (await read()).memberships.map((m) => m.urlId).toSorted())
    .toEqual(
      original.memberships
        .map((m) => m.urlId)
        .filter((id) => !removed.has(id))
        .toSorted(),
    )
  const after = await read()
  expect(after.revision).toBe(original.revision + 1)
  expect(after.urls.map((u) => u.id).toSorted()).toEqual(
    original.urls
      .map((u) => u.id)
      .filter((id) => !removed.has(id))
      .toSorted(),
  )
  await ui.texts(rows, [titles[0], titles[2], titles[3], titles[5]])
  await expect
    .poll(async () =>
      session.evaluate(
        'return Array.from(document.querySelectorAll("button")).filter(b=>b.textContent.trim()==="Undo").length',
      ),
    )
    .toBe(1)
  await click(button('Undo'))
  await expect
    .poll(async () => selectionSnapshotRestorationContent(await read()))
    .toEqual(selectionSnapshotRestorationContent(original))
  expect((await read()).revision).toBe(original.revision + 2)
  await session.webdriver('/refresh', {})
  await ui.texts(rows, [...titles])
})

test('Firefox domain selection prunes hidden results and respects no-confirmation settings', async ({
  firefoxNativeSession: session,
}) => {
  const { setup, ui, count, click, selected } = selection(session)
  await setup(false)
  await click(box(titles[0]))
  await click(button('Done'))
  await count(0)
  await click(button('Select tabs'))
  await selected([])
  await click(box(titles[0]))
  await click('[aria-label=\'Collapse "alpha.example"\']')
  await selected([])
  await click(button('Select all visible'))
  await selected(titles.slice(2))
  await click(button('Clear selection'))
  await selected([])
  await click('[aria-label=\'Expand "alpha.example"\']')
  await click(box(titles[0]))
  const search = 'input[placeholder="Search"]'
  await typeFirefox(session, search, 'Bravo')
  await selected([])
  expect(await ui.read(remove, 'el.disabled')).toBe(true)
  await click(box(titles[4]))
  await typeFirefox(session, search, 'Alpha')
  await selected([])
  expect(await ui.read(remove, 'el.disabled')).toBe(true)
  await click(button('Select all visible'))
  await selected(titles.slice(0, 2))
  await click(remove)
  expect(
    await session.evaluate(
      'return document.querySelectorAll(arguments[0]).length',
      [dialog],
    ),
  ).toBe(0)
  await expect
    .poll(async () =>
      (await readSelectedData(session)).urls.map((u) => u.title).toSorted(),
    )
    .toEqual(titles.slice(2).toSorted())
  await session.evaluate(
    'document.querySelector(arguments[0]).select(); document.execCommand("delete")',
    [search],
  )
  await session.webdriver('/refresh', {})
  await ui.texts(rows, titles.slice(2))
})

test('Firefox normal links and opening selected tabs preserve the exact URLs', async ({
  firefoxNativeSession: session,
}) => {
  const { click, ui, count, selected } = selection(session)
  await withLocalPage(async (origin) => {
    const fixture = createOpeningSelectionSeed(origin)
    const [first, , second] = fixture.persistence.urls
    if (!first || !second) {
      throw new Error('Selection fixture incomplete')
    }
    await seedFirefox(session, fixture)
    await session.navigate(route)
    const link = `a::text=${titles[0]}`
    await ui.visible(link)
    await count(0)
    expect(await ui.attribute(link, 'href')).toBe(first.url)
    const opened = async () =>
      session.evaluate(
        'return browser.tabs.query({}).then(tabs=>tabs.map(tab=>tab.url).filter(url=>url.startsWith("http://")).sort())',
      )
    await click(link)
    await expect.poll(opened).toEqual([first.url])
    await session.evaluate(
      'return browser.tabs.query({}).then(tabs=>browser.tabs.remove(tabs.find(tab=>tab.url===arguments[0]).id))',
      [first.url],
    )
    await expect.poll(opened).toEqual([])
    await click(button('Select tabs'))
    await ui.visible(box(titles[0]))
    await ui.read(box(titles[0]), 'el.focus()')
    await press(session, 'Space')
    await click(box(titles[4]))
    await selected([titles[0], titles[4]])
    const original = await readSelectedData(session)
    await click(button('Open selected'))
    await expect.poll(opened).toEqual([first.url, second.url].toSorted())
    expect(await readSelectedData(session)).toEqual(original)
  })
})
