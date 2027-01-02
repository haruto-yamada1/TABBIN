import { expect, test } from './helpers/firefox-extension'
import { withLocalPage } from './helpers/firefox-local-server'
import {
  clickFirefox,
  seedFirefox,
  typeFirefox,
} from './helpers/firefox-native'
import { createSidePanelFixture } from './helpers/side-panel'

test('Firefox sidebar opens on demand and shares the searchable extension page', async ({
  firefoxNativeSession: session,
}) => {
  const manifest = await session.evaluate(
    'return browser.runtime.getManifest()',
  )
  expect(manifest).toMatchObject({
    sidebar_action: {
      default_panel: `${session.origin}/sidepanel.html`,
      open_at_install: false,
    },
  })
  expect(manifest).not.toHaveProperty('side_panel')
  await seedFirefox(session, createSidePanelFixture())
  await session.navigate('launcher.html')
  const isOpen = async () =>
    session.evaluate('return browser.sidebarAction.isOpen({})')
  expect(await isOpen()).toBe(false)
  await expect
    .poll(async () =>
      session.evaluate('return document.querySelector("button")?.disabled'),
    )
    .toBe(false)
  await clickFirefox(session, 'button')
  await expect.poll(isOpen).toBe(true)
  await withLocalPage(async (origin) => {
    const url = `${origin}/article`
    const sidebar = 'browser.extension.getViews({type:"sidebar"})[0].document'
    const count = async () =>
      session.evaluate(
        'return browser.tabs.query({}).then(tabs=>tabs.filter(t=>t.url===arguments[0]).length)',
        [url],
      )
    await expect
      .poll(async () => session.evaluate(`return ${sidebar}.body.textContent`))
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
    await session.evaluate(`${sidebar}.querySelector(".panel-save").click()`)
    await expect
      .poll(async () => session.evaluate(`return ${sidebar}.body.textContent`))
      .toContain('Selected tab fixture')
    expect(await count()).toBe(1)
    await session.evaluate(
      `Array.from(${sidebar}.querySelectorAll("li button")).find(b=>b.textContent.includes("Selected tab fixture")).click()`,
    )
    await expect.poll(count).toBe(2)
  })
  await session.navigate('sidepanel.html')
  const content = async () => session.evaluate('return document.body.innerText')
  await expect.poll(content).toContain('Example Home')
  await typeFirefox(session, 'input', 'missing')
  await expect.poll(content).not.toContain('Example Home')
  await typeFirefox(session, 'input', 'Example')
  await expect.poll(content).toContain('Example Home')
  await clickFirefox(session, 'button[value=custom]')
  await expect.poll(content).toContain('参考資料')
  await expect.poll(isOpen).toBe(true)
})
