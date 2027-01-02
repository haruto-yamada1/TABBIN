import type { Locator, Page } from '@playwright/test'

import {
  createDomainCollectionFixture,
  createMembershipFixture,
  createUrlFixture,
} from '@/test/fixtures/persistenceBrowserFixtures'

import {
  createBaseSeed,
  defaultUserSettings,
  expect,
  getExtensionUrl,
  seedSavedTabsFixture,
  test,
} from './helpers/extension'

const host = 'analytics-keyboard.example.test'

const tabTo = async (page: Page, target: Locator) => {
  for (let count = 0; count < 60; count += 1) {
    // eslint-disable-next-line no-await-in-loop -- Tab は1回ずつ順に送る
    await page.keyboard.press('Tab')
    // eslint-disable-next-line no-await-in-loop -- 移動先を確かめてから次へ進む
    const isReached = await target.evaluate(
      (element) => element === document.activeElement,
    )
    if (isReached) {
      return
    }
  }
  throw new Error('the target was not reached by Tab')
}

/** 固定表示のグラフなどに覆われず、画面に見えているかを調べる。 */
const isUncovered = async (target: Locator) =>
  target.evaluate((element) => {
    const { height, width, x, y } = element.getBoundingClientRect()
    return element.contains(
      document.elementFromPoint(x + width / 2, y + height / 2),
    )
  })

test('analytics chart details open with the keyboard only (#1282)', async ({
  extensionId,
  page,
  serviceWorker,
}) => {
  const now = Date.now()
  const records = Array.from({ length: 2 }, (_, index) =>
    createUrlFixture(
      `keyboard-${index}`,
      `https://${host}/${index}`,
      `Page ${index}`,
      now,
    ),
  )
  await seedSavedTabsFixture(serviceWorker, {
    persistence: {
      categories: [],
      collections: [
        createDomainCollectionFixture('keyboard-domain', host, now),
      ],
      groups: [],
      memberships: records.map(({ id }, index) =>
        createMembershipFixture('keyboard-domain', id, now, index),
      ),
      urls: records,
    },
    storage: createBaseSeed({ userSettings: { ...defaultUserSettings } }),
  })
  await page.setViewportSize({ height: 800, width: 1280 })
  await page.goto(getExtensionUrl(extensionId, 'app.html#/analytics'))

  const chart = page.getByRole('application', { name: 'Saved count by domain' })
  await tabTo(page, chart)
  await expect(chart).toHaveCSS('outline-style', 'solid')

  const summary = page.getByText('Open an item from a list')
  await tabTo(page, summary)
  await page.keyboard.press('Enter')
  await tabTo(page, page.getByRole('button', { name: `${host}: 2` }))
  await page.keyboard.press('Enter')

  const heading = page.getByRole('heading', { name: 'Saved tabs in this item' })
  await expect(heading).toBeFocused()
  await expect.poll(async () => isUncovered(heading)).toBe(true)
  const openAll = page.getByRole('button', {
    name: 'Open all tabs in this item',
  })
  await page.keyboard.press('Tab')
  await expect(openAll).toBeFocused()
  expect(await isUncovered(openAll)).toBe(true)
})
