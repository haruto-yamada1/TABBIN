import type { Locator, Page } from '@playwright/test'

import {
  createDomainCollectionFixture,
  createMembershipFixture,
  createUrlFixture,
} from '@/test/fixtures/persistenceBrowserFixtures'

import {
  createBaseSeed,
  expect,
  getExtensionUrl,
  readPersistenceV2SavedTabsSnapshot,
  seedSavedTabsFixture,
  test,
} from './helpers/extension'

const savedAt = 1_700_000_000_000
const domains = ['foo-a', 'bar-b', 'foo-c', 'bar-d'].map(
  (name) => `${name}.example`,
)
const reorderedDomains = ['foo-c', 'bar-b', 'foo-a', 'bar-d'].map(
  (name) => `${name}.example`,
)

const createSeed = (categorized: boolean) => ({
  persistence: {
    categories: domains.map((domain) => ({
      collectionId: domain,
      createdAt: savedAt,
      id: `${domain}:docs`,
      keywords: [`${domain} keyword`],
      name: 'Docs',
      sortOrder: 0,
      updatedAt: savedAt,
    })),
    collections: domains.map((domain, sortOrder) => ({
      ...createDomainCollectionFixture(domain, domain, savedAt, sortOrder),
      ...(categorized ? { groupId: 'work' } : {}),
    })),
    groups: categorized
      ? [
          {
            createdAt: savedAt,
            id: 'work',
            name: 'Work',
            sortOrder: 0,
            updatedAt: savedAt,
          },
        ]
      : [],
    memberships: domains.map((domain) => ({
      ...createMembershipFixture(domain, `${domain}-url`, savedAt),
      categoryId: `${domain}:docs`,
    })),
    urls: domains.map((domain) =>
      createUrlFixture(
        `${domain}-url`,
        `https://${domain}/page`,
        `Page on ${domain}`,
        savedAt,
      ),
    ),
  },
  storage: createBaseSeed(),
})

const centerOf = async (target: Locator) => {
  const box = await target.boundingBox()
  if (!box) {
    throw new Error('Drag target is not visible')
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

const dragDomain = async (page: Page, from: string, to: string) => {
  const handleOf = (domain: string) =>
    page
      .locator(`[data-domain-id="${domain}"]`)
      .getByTestId('drag-handle')
      .first()
  const start = await centerOf(handleOf(from))
  const end = await centerOf(handleOf(to))
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 5, start.y + 5)
  await page.mouse.move(end.x, end.y + 10, { steps: 15 })
  await page.mouse.up()
  // dnd-kit discards clicks for 50 ms after a drop. Its timer is already queued,
  // so an equal delay resolves only after the confirm button accepts clicks.
  await page.evaluate(
    async () =>
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 50)
      }),
  )
}

for (const categorized of [false, true]) {
  test(`reordering ${categorized ? 'categorized' : 'uncategorized'} domains while searching keeps the domains that do not match`, async ({
    extensionId,
    page,
    serviceWorker,
  }) => {
    await seedSavedTabsFixture(serviceWorker, createSeed(categorized))
    const before = await readPersistenceV2SavedTabsSnapshot(serviceWorker)
    await page.setViewportSize({ height: 1200, width: 1200 })
    await page.goto(
      getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=domain'),
    )
    const headings = page
      .getByTestId('domain-scroll-target')
      .getByRole('heading', { level: 2 })
    await expect(headings).toHaveText(domains)

    const search = page.getByRole('textbox', { exact: true, name: 'Search' })
    const confirm = page.getByRole('button', { name: /^Confirm .*reorder/iu })
    const cancel = page.getByRole('button', { name: /^Cancel .*reorder/iu })
    // 見出しの「すべて削除」1 個と、表示中の foo 2 サイトの「すべて削除」。
    const deleteAllButtons = page.getByRole('button', {
      name: new RegExp(
        `^Delete all tabs for "(${categorized ? 'Work' : 'Uncategorized domains'}|foo-.*)"$`,
        'u',
      ),
    })
    const disabledDeleteAllButtons = deleteAllButtons.and(
      page.locator(':disabled'),
    )
    await search.fill('foo')
    await expect(headings).toHaveText(['foo-a.example', 'foo-c.example'])
    await expect(deleteAllButtons).toHaveCount(3)
    await expect(disabledDeleteAllButtons).toHaveCount(0)

    // 並び替えが未確定の間だけ、検索結果の一括削除を止める (#1277)。
    await dragDomain(page, 'foo-a.example', 'foo-c.example')
    await expect(headings).toHaveText(['foo-c.example', 'foo-a.example'])
    await expect(disabledDeleteAllButtons).toHaveCount(3)
    await cancel.click()
    await expect(cancel).toBeHidden()
    await expect(headings).toHaveText(['foo-a.example', 'foo-c.example'])
    await expect(deleteAllButtons).toHaveCount(3)
    await expect(disabledDeleteAllButtons).toHaveCount(0)

    await dragDomain(page, 'foo-a.example', 'foo-c.example')
    await expect(headings).toHaveText(['foo-c.example', 'foo-a.example'])
    await expect(disabledDeleteAllButtons).toHaveCount(3)
    await confirm.click()
    await expect(confirm).toBeHidden()
    await expect(deleteAllButtons).toHaveCount(3)
    await expect(disabledDeleteAllButtons).toHaveCount(0)

    await search.fill('')
    await expect(headings).toHaveText(reorderedDomains)
    await page.reload()
    await expect(headings).toHaveText(reorderedDomains)

    const after = await readPersistenceV2SavedTabsSnapshot(serviceWorker)
    expect(after.memberships).toEqual(before.memberships)
    expect(after.categories).toEqual(before.categories)
    expect(after.urls).toEqual(before.urls)
    expect(
      Object.fromEntries(
        after.collections.map(({ groupId, id }) => [id, groupId]),
      ),
    ).toEqual(
      Object.fromEntries(
        before.collections.map(({ groupId, id }) => [id, groupId]),
      ),
    )
  })
}
