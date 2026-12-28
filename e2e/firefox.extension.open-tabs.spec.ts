import type { FirefoxExtensionSession } from '#firefox-extension-session'
import { z } from 'zod'

import { readSavedTabsSnapshotInPage } from './helpers/extension'
import { expect, test } from './helpers/firefox-extension'
import { withLocalPage } from './helpers/firefox-local-server'
import { seedFirefox } from './helpers/firefox-native'
import { createOpenTabsFixture, trackOpenTabQueries } from './helpers/open-tabs'

const section = '[data-testid="open-tabs-section"]'

const liveTab = async (session: FirefoxExtensionSession, url: string) => {
  const id = z
    .number()
    .parse(
      await session.evaluate(
        'return browser.tabs.create({url:arguments[0],active:false}).then(tab=>tab.id)',
        [url],
      ),
    )
  return {
    close: async () =>
      session.evaluate('return browser.tabs.remove(arguments[0])', [id]),
    goto: async (next: string) =>
      session.evaluate(
        'return browser.tabs.update(arguments[0],{url:arguments[1]})',
        [id, next],
      ),
    title: async () =>
      session.evaluate(
        'return browser.tabs.get(arguments[0]).then(tab=>tab.title)',
        [id],
      ),
  }
}

const checkOpenState = async (
  session: FirefoxExtensionSession,
  url: string,
  open: boolean,
  hover = false,
) => {
  const { evaluate } = session
  const state = async () =>
    evaluate(
      `
 const link=Array.from(document.links).find(a=>a.href===arguments[0] && !a.closest('[data-testid="open-tabs-section"]'))
 const row=link?.closest('li')
 const handle=row?.querySelector('[aria-label^="Drag to reorder tab"]')
 if(!handle)return null
 const description=(handle.getAttribute("aria-describedby")??'').split(/\\s+/u).map(id=>document.getElementById(id)?.textContent??'').join(' ')
 const labels=[...row.querySelectorAll('span')].filter(s=>s.textContent==='Open now')
 const icon=handle.querySelector('svg')
 return {description,aria:handle.getAttribute('aria-description'),states:labels.map(x=>x.className),
 green:icon.classList.contains('text-emerald-600'),dark:icon.classList.contains('dark:text-emerald-400'),
 muted:icon.classList.contains('text-muted-foreground')}
 `,
      [url],
    )
  const tooltip = async () =>
    evaluate(
      `return Array.from(document.querySelectorAll('[role="tooltip"]')).filter(t=>t.checkVisibility()).map(t=>t.textContent.trim())`,
    )
  await expect.poll(tooltip).not.toContain('Open now')
  const instructions = /Space.*Enter.*arrow.*Escape/iu
  const active = /Space.*Enter.*arrow.*Escape.*Open now/iu
  await expect.poll(state).toMatchObject(
    open
      ? {
          description: expect.stringMatching(active),
          aria: 'Open now',
          states: [expect.stringMatching(/\bsr-only\b/u)],
          green: true,
          dark: true,
        }
      : {
          description: expect.stringMatching(instructions),
          aria: null,
          states: [],
          green: false,
          muted: true,
        },
  )
  if (!hover) {
    return
  }
  const target = await evaluate(
    `const row=Array.from(document.links).find(a=>a.href===arguments[0]&&!a.closest('[data-testid="open-tabs-section"]')).closest('li')
 const handle=row.querySelector('[aria-label^="Drag to reorder tab"]')
 handle.scrollIntoView({block:'center'})
 return handle`,
    [url],
  )
  const move = async (
    origin: unknown,
    x: number,
    y: number,
    duration: number,
  ) =>
    session.webdriver('/actions', {
      actions: [
        {
          type: 'pointer',
          id: 'hover',
          parameters: { pointerType: 'mouse' },
          actions: [{ type: 'pointerMove', origin, x, y, duration }],
        },
      ],
    })
  await move(target, 0, 0, 0)
  await expect.poll(tooltip).toContain('Open now')
  const [width, height] = z
    .tuple([z.number(), z.number()])
    .parse(await evaluate('return [innerWidth,innerHeight]'))
  await move('viewport', width - 1, height - 1, 210)
  await expect.poll(tooltip).not.toContain('Open now')
}

test.use({ firefoxAppProbe: { install: trackOpenTabQueries } })

for (const mode of ['domain', 'custom'] as const) {
  test(`Firefox ${mode} saved URLs follow live tabs and preserve saved data`, async ({
    firefoxNativeSession: session,
  }) => {
    const { evaluate } = session
    const queryCount = async () =>
      evaluate('return window.__openTabsQueryCount')
    const snapshot = async () =>
      evaluate(`return (${readSavedTabsSnapshotInPage.toString()})()`)
    const show = async () =>
      session.navigate(`app.html#/saved-tabs?mode=${mode}`)
    await withLocalPage(async (origin) => {
      const first = `${origin}/article`
      const second = `${origin}/other`
      const hash = `${first}#section`
      await seedFirefox(session, createOpenTabsFixture(origin))
      const before = await snapshot()
      const existing = await liveTab(session, first)
      await session.navigate('icon/128.png')
      await show()
      await checkOpenState(session, first, true, true)
      await expect
        .poll(async () =>
          evaluate(
            'return Array.from(document.querySelectorAll(arguments[0]+" li a")).some(a=>a.textContent.trim()==="Saved article"&&a.checkVisibility())',
            [section],
          ),
        )
        .toBe(true)
      await checkOpenState(session, second, false)
      await checkOpenState(session, hash, false)
      expect(await queryCount()).toBe(1)
      const duplicate = await liveTab(session, first)
      await existing.close()
      await checkOpenState(session, first, true)
      await duplicate.close()
      await checkOpenState(session, first, false)
      const live = await liveTab(session, first)
      await checkOpenState(session, first, true)
      await live.goto(second)
      await checkOpenState(session, first, false)
      await checkOpenState(session, second, true)
      await live.goto(first)
      await expect.poll(live.title).toBe('Selected tab fixture')
      await live.goto(hash)
      await checkOpenState(session, second, false)
      await checkOpenState(session, hash, true)
      await checkOpenState(session, first, false)
      await expect.poll(live.title).toBe('Updated article title')
      expect(await queryCount()).toBe(1)
      await session.webdriver('/refresh', {})
      await checkOpenState(session, hash, true, true)
      await checkOpenState(session, first, false)
      expect(await queryCount()).toBe(1)
      await live.close()
      await checkOpenState(session, hash, false)
      await expect
        .poll(async () =>
          evaluate('return document.querySelectorAll(arguments[0]).length', [
            section,
          ]),
        )
        .toBe(0)
      expect(await snapshot()).toEqual(before)
    })
  })
}
