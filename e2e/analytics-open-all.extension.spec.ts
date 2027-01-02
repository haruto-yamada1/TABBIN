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
  readPersistenceV2SavedTabsSnapshot,
  seedSavedTabsFixture,
  test,
} from './helpers/extension'

const origin = 'https://analytics-open.example.test'
// 1 つのウィンドウを作るときの上限（5 件）を超える件数にする。
const urls = Array.from({ length: 6 }, (_, index) => `${origin}/${index}`)

for (const openAllInNewWindow of [false, true]) {
  test(`analytics "Open all" uses ${openAllInNewWindow ? 'one new window' : 'the current window'} when the setting is ${openAllInNewWindow ? 'on' : 'off'} (#1342)`, async ({
    extensionContext,
    extensionId,
    page,
    serviceWorker,
  }) => {
    await extensionContext.route(`${origin}/**`, async (route) =>
      route.fulfill({
        body: '<!doctype html><title>Opened</title>',
        contentType: 'text/html',
      }),
    )
    const now = Date.now()
    const records = urls.map((url, index) =>
      createUrlFixture(`open-${index}`, url, `Page ${index}`, now),
    )
    await seedSavedTabsFixture(serviceWorker, {
      persistence: {
        categories: [],
        collections: [
          createDomainCollectionFixture(
            'open-domain',
            new URL(origin).host,
            now,
          ),
        ],
        groups: [],
        memberships: records.map(({ id }, index) =>
          createMembershipFixture('open-domain', id, now, index),
        ),
        urls: records,
      },
      storage: createBaseSeed({
        userSettings: { ...defaultUserSettings, openAllInNewWindow },
      }),
    })
    const before = await readPersistenceV2SavedTabsSnapshot(serviceWorker)
    await page.goto(getExtensionUrl(extensionId, 'app.html#/analytics'))
    await page
      .getByRole('button', { name: 'Review uncategorized tabs', exact: true })
      .click()
    await page
      .getByTestId('analytics-drilldown-panel')
      .getByRole('button', { name: 'Open all tabs in this item' })
      .click()

    const readOpened = async () =>
      serviceWorker.evaluate(
        async ({ analyticsUrl, prefix }) => {
          const tabs = await chrome.tabs.query({})
          const current = tabs.find(({ url }) => url?.startsWith(analyticsUrl))
          const opened = tabs.filter(({ pendingUrl, url }) =>
            (pendingUrl ?? url)?.startsWith(prefix),
          )
          return {
            inCurrentWindow: opened.filter(
              ({ windowId }) => windowId === current?.windowId,
            ).length,
            urls: opened
              .map(({ pendingUrl, url }) => pendingUrl ?? url ?? '')
              .toSorted((left, right) => left.localeCompare(right)),
            windows: new Set(opened.map(({ windowId }) => windowId)).size,
          }
        },
        {
          analyticsUrl: getExtensionUrl(extensionId, 'app.html'),
          prefix: origin,
        },
      )
    await expect.poll(readOpened).toEqual({
      inCurrentWindow: openAllInNewWindow ? 0 : urls.length,
      urls,
      windows: 1,
    })
    expect(await readPersistenceV2SavedTabsSnapshot(serviceWorker)).toEqual(
      before,
    )
  })
}
