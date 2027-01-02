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
        userSettings: {
          ...defaultUserSettings,
          openAllInNewWindow,
          removeTabAfterOpen: false,
        },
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

test('analytics "Open all" shows the real count, keeps tabs in the background and can be stopped (#1279)', async ({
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
  const total = 30
  const now = Date.now()
  const records = Array.from({ length: total }, (_, index) =>
    createUrlFixture(
      `stop-${index}`,
      `${origin}/${index}`,
      `Page ${index}`,
      now,
    ),
  )
  await seedSavedTabsFixture(serviceWorker, {
    persistence: {
      categories: [],
      collections: [
        createDomainCollectionFixture('stop-domain', new URL(origin).host, now),
      ],
      groups: [],
      memberships: records.map(({ id }, index) =>
        createMembershipFixture('stop-domain', id, now, index),
      ),
      urls: records,
    },
    storage: createBaseSeed({
      userSettings: { ...defaultUserSettings, openUrlInBackground: true },
    }),
  })
  await page.goto(getExtensionUrl(extensionId, 'app.html#/analytics'))
  // 中止を押せるように作成依頼を遅らせ、依頼と完了の件数を数える。
  await page.evaluate(() => {
    const create = chrome.tabs.create.bind(chrome.tabs)
    const calls = { finished: 0, started: 0 }
    Reflect.set(globalThis, 'tabCreateCalls', calls)
    Reflect.set(
      chrome.tabs,
      'create',
      async (properties: chrome.tabs.CreateProperties) => {
        calls.started += 1
        await new Promise((resolve) => setTimeout(resolve, 1000))
        const tab = await create(properties)
        calls.finished += 1
        return tab
      },
    )
  })
  await page
    .getByRole('button', { name: 'Review uncategorized tabs', exact: true })
    .click()
  await page
    .getByTestId('analytics-drilldown-panel')
    .getByRole('button', { name: 'Open all tabs in this item' })
    .click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText(`${total} tabs`)
  await dialog.getByRole('button', { name: 'Open', exact: true }).click()

  const running = page
    .locator('[data-sonner-toast]')
    .filter({ hasText: `Opening ${total} URLs…` })
  await running.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(running).toHaveCount(0)

  const readCalls = async () =>
    page.evaluate(
      () =>
        Reflect.get(globalThis, 'tabCreateCalls') as {
          finished: number
          started: number
        },
    )
  // 中止しなければ、完了した直後に次の依頼が始まり、両者は全件まで揃わない。
  await expect
    .poll(async () => {
      const { finished, started } = await readCalls()
      return started - finished
    })
    .toBe(0)
  const { started } = await readCalls()
  expect(started).toBeGreaterThan(0)
  expect(started).toBeLessThan(total)
  await expect
    .poll(async () =>
      serviceWorker.evaluate(async (prefix) => {
        const tabs = await chrome.tabs.query({})
        const opened = tabs.filter(({ pendingUrl, url }) =>
          (pendingUrl ?? url)?.startsWith(prefix),
        )
        return {
          active: opened.filter(({ active }) => active).length,
          count: opened.length,
        }
      }, origin),
    )
    .toEqual({ active: 0, count: started })
  // 開いた分だけを保存一覧から削除し、止めて開かなかった分は残す。
  await expect
    .poll(
      async () =>
        (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).urls.length,
    )
    .toBe(total - started)
})

test('analytics "Open all" removes opened tabs when "remove after opening" is on, keeps favorites and can be undone (#1279)', async ({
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
  const records = ['favorite', 'first', 'second'].map((id) => ({
    ...createUrlFixture(id, `${origin}/${id}`, `Page ${id}`, now),
    ...(id === 'favorite' ? { isFavorite: true } : {}),
  }))
  await seedSavedTabsFixture(serviceWorker, {
    persistence: {
      categories: [],
      collections: [
        createDomainCollectionFixture(
          'remove-domain',
          new URL(origin).host,
          now,
        ),
      ],
      groups: [],
      memberships: records.map(({ id }, index) =>
        createMembershipFixture('remove-domain', id, now, index),
      ),
      urls: records,
    },
    storage: createBaseSeed({
      userSettings: {
        ...defaultUserSettings,
        protectFavoriteFromAutoRemoval: true,
        removeTabAfterOpen: true,
      },
    }),
  })
  const readSavedIds = async () =>
    (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).urls
      .map(({ id }) => id)
      .toSorted((left, right) => left.localeCompare(right))
  await page.goto(getExtensionUrl(extensionId, 'app.html#/analytics'))
  await page
    .getByRole('button', { name: 'Review uncategorized tabs', exact: true })
    .click()
  const panel = page.getByTestId('analytics-drilldown-panel')
  await panel
    .getByRole('button', { name: 'Open all tabs in this item' })
    .click()

  const removed = page
    .locator('[data-sonner-toast]')
    .filter({ hasText: 'Removed 2 opened tabs from saved data' })
  await expect(removed).toBeVisible()
  expect(await readSavedIds()).toEqual(['favorite'])
  await expect(panel).toContainText('Page favorite')
  await expect(panel).not.toContainText('Page first')

  await removed.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(readSavedIds).toEqual(['favorite', 'first', 'second'])
  await expect(panel).toContainText('Page first')
})
