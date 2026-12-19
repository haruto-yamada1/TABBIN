import type { FirefoxExtensionSession } from '#firefox-extension-session'
import type { TestInfo } from '@playwright/test'
import { z } from 'zod'

import { expect, test } from './helpers/firefox-extension'
import {
  clickFirefox,
  seedFirefox,
  typeFirefox,
} from './helpers/firefox-native'
import {
  collectWarmSamples,
  completionTimeout,
  createSearchFixture,
  domainCount,
  href,
  measureQuery,
  observeSearchInput,
  projectCount,
  recordSearchPerformance,
  rowSelector,
} from './helpers/search-performance'
import type { SearchInput } from './helpers/search-performance'

const search = 'input[aria-label="検索"]'
const sample = z
  .object({
    trusted: z.boolean(),
    nextPaintOpportunityMs: z.number().nullable(),
    resultDomMs: z.number().nullable(),
    resultPaintOpportunityMs: z.number().nullable(),
    observedBodyMutations: z.number(),
    renderedRows: z.number(),
    readonlyTransactions: z.number(),
    savedTabsSnapshotTransactions: z.number(),
    indexedDbUrlRowsRead: z.number(),
    readWorkSettledMs: z.number().nullable(),
  })
  .nullable()

const nativeInput = (session: FirefoxExtensionSession): SearchInput => ({
  arm: async (query, expected) => {
    await session.evaluate(
      'window.tabbinSearchProbe.arm(arguments[0],arguments[1])',
      [query, expected],
    )
  },
  // Match Playwright fill: one browser edit, even for multi-character Japanese
  // queries. The probe checks event.isTrusted and subsequent DOM changes.
  fill: async (query) => {
    const inserted = await session.evaluate(
      `document.querySelector(arguments[0]).select()
   return document.execCommand('insertText',false,arguments[1])`,
      [search, query],
    )
    expect(inserted).toBe(true)
  },
  read: async () =>
    sample.parse(
      await session.evaluate('return window.tabbinSearchProbe.sample'),
    ),
})

const runNativeSearch = async (
  session: FirefoxExtensionSession,
  mode: 'domain' | 'custom',
  size: number,
  testInfo: TestInfo,
) => {
  const { evaluate } = session
  const rows = async (expected: string[]) => {
    await expect
      .poll(
        async () =>
          evaluate(
            'return Array.from(document.querySelectorAll(arguments[0]),link=>link.getAttribute("href")).sort()',
            [rowSelector],
          ),
        { timeout: completionTimeout },
      )
      .toEqual(expected.toSorted())
  }
  const browse = async () => {
    await expect
      .poll(
        async () =>
          evaluate(
            `return Array.from(document.querySelectorAll('button[aria-expanded="false"]')).filter(button=>/^「.*」を展開$/u.test(button.getAttribute("aria-label")??"")).length`,
          ),
        { timeout: completionTimeout },
      )
      .toBe(mode === 'domain' ? domainCount : projectCount)
    await rows([])
  }
  await seedFirefox(session, createSearchFixture(size))
  await session.navigate(`app.html#/saved-tabs?mode=${mode}`)
  await expect
    .poll(async () =>
      evaluate(
        'return document.querySelector(arguments[0])?.checkVisibility()',
        [search],
      ),
    )
    .toBe(true)
  await evaluate(`return (${observeSearchInput.toString()})(arguments[0])`, [
    rowSelector,
  ])
  await browse()
  await clickFirefox(session, search)
  const input = nativeInput(session)
  await measureQuery(input, '琥珀夜空', [href(0)])
  const samples = await collectWarmSamples(input)
  const broad =
    size <= 1000
      ? await measureQuery(
          input,
          'search-benchmark',
          Array.from({ length: size }, (_, i) => href(i)),
        )
      : undefined
  await input.fill('HAYSTACK')
  await rows([href(0)])
  await input.fill('深緑渓谷')
  await rows([href(1)])
  if (mode === 'domain') {
    await input.fill('体観測')
    await rows(
      Array.from({ length: size / domainCount }, (_, i) =>
        href(i * domainCount),
      ),
    )
  }
  await clickFirefox(session, 'button[aria-label="検索をクリア"]')
  const value = async () =>
    evaluate('return document.querySelector(arguments[0]).value', [search])
  await expect.poll(value).toBe('')
  await browse()
  await input.fill('no-such-record-zzzzzzzzzz')
  await rows([])
  await typeFirefox(session, search, '琥珀夜空')
  await typeFirefox(session, search, '深緑渓谷')
  await expect.poll(value).toBe('深緑渓谷')
  await rows([href(1)])
  await recordSearchPerformance(
    testInfo,
    mode,
    size,
    samples,
    broad,
    'firefox',
    session.version,
  )
}

for (const size of [1_000, 10_000]) {
  for (const mode of ['domain', 'custom'] as const) {
    test(`Firefox ${mode} search latency with ${size} synthetic URLs`, async ({
      firefoxNativeSession: session,
    }, testInfo) => {
      test.setTimeout(180_000)
      await runNativeSearch(session, mode, size, testInfo)
      const { evaluate } = session
      await expect
        .poll(async () =>
          evaluate(
            'return Array.from(document.links).some(a=>a.textContent.includes("深緑渓谷 RiverSong") && a.checkVisibility())',
          ),
        )
        .toBe(true)
    })
  }
}
