import {
  createCustomCollectionFixture,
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

const collectionName = '開発資料'
const domain = 'reference.example'
const categoryName = '後で読む'
const defaultProjectTitle = 'Saved to the default project'
const guideTitle = '日本語 React Guide'
const savedAt = Date.parse('2026-11-29T00:00:00Z')

const createFixture = () => {
  const urls = [
    createUrlFixture(
      'guide',
      `https://${domain}/docs?topic=C%2B%2B#intro`,
      guideTitle,
      savedAt,
    ),
    createUrlFixture('exact', `https://${domain}/react`, 'React', savedAt),
    createUrlFixture('other', `https://${domain}/other`, 'Separate', savedAt),
  ]
  const categories = ['domain', 'project'].map((collectionId) => ({
    id: `${collectionId}-later`,
    collectionId,
    createdAt: savedAt,
    keywords: [],
    name: categoryName,
    sortOrder: 0,
    updatedAt: savedAt,
  }))

  return {
    storage: createBaseSeed(),
    persistence: {
      urls: [
        ...urls,
        createUrlFixture(
          'default',
          'https://default.example/item',
          defaultProjectTitle,
          savedAt,
        ),
      ],
      categories,
      groups: [
        {
          id: 'parent',
          name: collectionName,
          createdAt: savedAt,
          sortOrder: 0,
          updatedAt: savedAt,
        },
      ],
      collections: [
        {
          ...createDomainCollectionFixture('domain', domain, savedAt),
          groupId: 'parent',
        },
        createCustomCollectionFixture('project', collectionName, savedAt, 0),
        createCustomCollectionFixture('secondary', 'Shared items', savedAt, 10),
        createCustomCollectionFixture(
          'custom-uncategorized',
          '未分類',
          savedAt,
          20,
        ),
      ],
      memberships: [
        ...['domain', 'project'].flatMap((id) =>
          urls.map((url, index) => ({
            ...createMembershipFixture(id, url.id, savedAt, index),
            ...(url.id === 'guide' ? { categoryId: `${id}-later` } : {}),
          })),
        ),
        createMembershipFixture('secondary', 'guide', savedAt),
        createMembershipFixture('custom-uncategorized', 'default', savedAt),
      ],
    },
  }
}

test('Saved Tabs search retains its query and applies the same matching rules across modes', async ({
  extensionId,
  page,
  serviceWorker,
}, testInfo) => {
  await seedSavedTabsFixture(serviceWorker, createFixture())
  const before = await readPersistenceV2SavedTabsSnapshot(serviceWorker)
  await page.setViewportSize({ width: 500, height: 780 })
  await page.goto(
    getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=domain'),
  )

  const search = page.getByRole('textbox', { name: 'Search', exact: true })
  const guide = page.getByRole('link', { name: guideTitle, exact: true })
  const exact = page.getByRole('link', { name: 'React', exact: true })
  const other = page.getByRole('link', { name: 'Separate', exact: true })
  await expect(other).toBeVisible()

  await search.fill(collectionName)
  await expect(other).toBeVisible()
  await expect(search).toHaveAccessibleDescription(
    'Matching a domain or visible parent category name includes all its tabs.',
  )
  await search.fill(categoryName)
  await expect(guide).toHaveCount(1)
  await expect(exact).toHaveCount(0)
  await expect(other).toHaveCount(0)
  await search.fill('?topic=c%2b%2b#')
  await expect(guide).toHaveCount(1)

  await page.getByRole('combobox', { name: 'Switch view mode' }).click()
  await page.getByRole('option', { name: 'Custom mode', exact: true }).click()
  await expect(search).toHaveValue('?topic=c%2b%2b#')
  await expect(guide).toHaveCount(2)
  await expect(other).toHaveCount(0)
  await expect(search).toHaveAccessibleDescription(
    'Matching a project name includes all tabs in that project.',
  )

  await search.fill(categoryName)
  await expect(guide).toHaveCount(1)
  await expect(exact).toHaveCount(0)
  await search.fill(collectionName)
  await expect(other).toBeVisible()
  await expect(guide).toHaveCount(1)
  await search.press('Escape')
  await page.screenshot({
    path: testInfo.outputPath('custom-search-scope.png'),
  })

  await search.fill('recat')
  await expect(
    page.getByText('No matching results', { exact: true }),
  ).toBeVisible()
  await expect(exact).toHaveCount(0)
  await page
    .getByRole('button', { name: 'Clear search', exact: true })
    .last()
    .press('Enter')
  await expect(search).toHaveValue('')
  await expect(other).toBeVisible()

  await search.fill('Uncategorized')
  await expect(
    page.getByRole('link', { name: defaultProjectTitle, exact: true }),
  ).toBeVisible()
  await expect(guide).toHaveCount(0)

  await search.fill(' ')
  await expect(guide).toHaveCount(2)
  await search.selectText()
  await search.pressSequentially('recat')
  await search.selectText()
  await search.pressSequentially('#')
  await expect(search).toHaveValue('#')
  await expect(guide).toHaveCount(2)
  await expect(exact).toHaveCount(0)
  expect(await readPersistenceV2SavedTabsSnapshot(serviceWorker)).toEqual(
    before,
  )
})
