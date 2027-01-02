import type { Page } from '@playwright/test'

import {
  createDomainCollectionFixture,
  createEmptyPersistenceFixture,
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
  triggerToolbarAction,
} from './helpers/extension'

const domain = 'last-url.example.test'
const savedUrl = `https://${domain}/saved`
const nextUrl = `https://${domain}/next`

/** サイトの保存 URL が0件になる、利用者の操作。 */
const removals: readonly {
  readonly name: string
  readonly remove: (page: Page) => Promise<void>
}[] = [
  {
    name: 'opening the last saved URL of a site',
    remove: async (page) =>
      page
        .getByTestId('sortable-url-item')
        .getByRole('link', { name: 'First guide' })
        .click(),
  },
  {
    name: 'deleting a whole site',
    remove: async (page) => {
      await page
        .getByRole('button', { name: `Delete all tabs for "${domain}"` })
        .click()
      // 再読み込みしなくても、0件になったサイトは一覧から消える。
      await expect(page.getByTestId('saved-tabs-empty-state')).toBeVisible()
      await expect(page.getByTestId('domain-scroll-target')).toHaveCount(0)
    },
  },
]

for (const { name, remove } of removals) {
  test(`${name} keeps its categories for the next save`, async ({
    extensionContext,
    extensionId,
    page,
    serviceWorker,
  }) => {
    const savedAt = Date.now() - 1000
    const site = {
      ...createDomainCollectionFixture('site', domain, savedAt),
      groupId: 'work',
    }
    const category = {
      collectionId: 'site',
      createdAt: savedAt,
      id: 'docs',
      keywords: ['guide'],
      name: 'Docs',
      sortOrder: 0,
      updatedAt: savedAt,
    }
    await seedSavedTabsFixture(serviceWorker, {
      persistence: {
        ...createEmptyPersistenceFixture(),
        categories: [category],
        collections: [site],
        groups: [
          {
            createdAt: savedAt,
            id: 'work',
            name: 'Work',
            sortOrder: 0,
            updatedAt: savedAt,
          },
        ],
        memberships: [
          {
            ...createMembershipFixture('site', 'saved', savedAt),
            categoryId: 'docs',
          },
        ],
        urls: [createUrlFixture('saved', savedUrl, 'First guide', savedAt)],
      },
      storage: createBaseSeed({
        userSettings: {
          ...defaultUserSettings,
          clickBehavior: 'saveCurrentTab',
          enableCategories: true,
          language: 'en',
          removeTabAfterOpen: true,
        },
      }),
    })
    await extensionContext.route(`https://${domain}/**`, async (route) =>
      route.fulfill({
        body: '<!doctype html><title>Second guide</title>',
        contentType: 'text/html',
      }),
    )
    await page.goto(
      getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=domain'),
    )
    const items = page.getByTestId('sortable-url-item')
    await expect(items.getByRole('link', { name: 'First guide' })).toBeVisible()
    await remove(page)

    // 0件になったサイトは一覧に出さず、設定だけを保存領域に残す。
    await expect
      .poll(async () => {
        const snapshot = await readPersistenceV2SavedTabsSnapshot(serviceWorker)
        return {
          categories: snapshot.categories,
          siteGroups: snapshot.collections
            .filter(({ id }) => id === 'site')
            .map(({ groupId }) => groupId),
          urls: snapshot.urls,
        }
      })
      .toEqual({ categories: [category], siteGroups: ['work'], urls: [] })
    await page.bringToFront()
    await page.reload()
    await expect(page.getByTestId('saved-tabs-empty-state')).toBeVisible()
    await expect(
      page.getByRole('button', { name: /Save all tabs/ }),
    ).toBeVisible()
    await expect(page.getByTestId('domain-scroll-target')).toHaveCount(0)

    const web = await extensionContext.newPage()
    await web.goto(nextUrl)
    await triggerToolbarAction(extensionContext, web, extensionId)
    await expect
      .poll(async () => {
        const { memberships } =
          await readPersistenceV2SavedTabsSnapshot(serviceWorker)
        return memberships
          .filter(({ collectionId }) => collectionId === 'site')
          .map(({ categoryId }) => categoryId)
      })
      .toEqual(['docs'])
    await page.bringToFront()
    await page.reload()
    await expect(page.getByRole('group', { name: /Work/ })).toBeVisible()
    await expect(
      items.getByRole('link', { name: 'Second guide' }),
    ).toBeVisible()
  })
}
