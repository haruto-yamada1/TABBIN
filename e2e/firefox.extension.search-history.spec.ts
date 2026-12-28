import { z } from 'zod'

import { readSavedTabsSnapshotInPage } from './helpers/extension'
import { expect, test } from './helpers/firefox-extension'
import {
  seedFirefox,
  clickFirefox,
  typeFirefox,
} from './helpers/firefox-native'
import {
  createSearchHistoryFixture,
  readHistoryLayout,
} from './helpers/search-history'

const history = 'ul[aria-label="Search history"]'
const input = 'input[aria-label="Search"]'

for (const mode of ['domain', 'custom'] as const) {
  test(`Firefox ${mode} search history follows input and survives reload`, async ({
    firefoxNativeSession: session,
  }, testInfo) => {
    const { evaluate } = session
    await seedFirefox(session, createSearchHistoryFixture())
    const snapshot = async () =>
      evaluate(`return (${readSavedTabsSnapshotInPage.toString()})()`)
    const before = await snapshot()
    await session.navigate(`app.html#/saved-tabs?mode=${mode}`)
    const rows = async () =>
      evaluate(
        `return document.querySelectorAll('a[href^="https://history.example/"]').length`,
      )
    const entries = async () =>
      evaluate(
        'return Array.from(document.querySelectorAll(arguments[0]+" li button span")).map(item=>({text:item.textContent,visible:item.checkVisibility()}))',
        [history],
      )
    const visible = (text: string) => ({ text, visible: true })
    const value = async () =>
      evaluate('return document.querySelector(arguments[0]).value', [input])
    await expect.poll(rows).toBe(2)
    await clickFirefox(session, input)
    await expect
      .poll(entries)
      .toEqual([visible('youtube ご飯'), visible('太郎 ご飯')])
    const layout = z
      .object({
        panelZIndex: z.number(),
        maxStickyZIndex: z.number(),
        coveredByStickyHeader: z.boolean(),
      })
      .parse(
        await evaluate(
          `return (${readHistoryLayout.toString()})(document.querySelector('[data-testid="search-history-panel"]'))`,
        ),
      )
    expect(layout.panelZIndex).toBeGreaterThan(layout.maxStickyZIndex)
    expect(layout.coveredByStickyHeader).toBe(false)
    await typeFirefox(session, input, 'youtube')
    await expect.poll(rows).toBe(1)
    await expect.poll(entries).toEqual([visible('youtube ご飯')])
    const png = z
      .string()
      .parse(await session.webdriver('/screenshot', undefined, 'GET'))
    await testInfo.attach('search-history', {
      body: Buffer.from(png, 'base64'),
      contentType: 'image/png',
    })
    await expect
      .poll(async () =>
        evaluate('return browser.storage.local.get("savedTabsSearchHistory")'),
      )
      .toEqual({
        savedTabsSearchHistory: ['youtube', 'youtube ご飯', '太郎 ご飯'],
      })
    await expect.poll(entries).toEqual([visible('youtube ご飯')])
    await clickFirefox(
      session,
      `${history} button[aria-label="Remove youtube ご飯 from search history"]`,
    )
    await expect.poll(entries).toEqual([])
    await expect.poll(value).toBe('youtube')
    await session.webdriver('/refresh', {})
    await expect.poll(rows).toBe(2)
    await clickFirefox(session, input)
    await expect
      .poll(entries)
      .toEqual([visible('youtube'), visible('太郎 ご飯')])
    await clickFirefox(session, `${history} li:first-child button:first-child`)
    await expect.poll(value).toBe('youtube')
    expect(await snapshot()).toEqual(before)
  })
}
