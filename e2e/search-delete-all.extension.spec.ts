import {
  expect,
  getExtensionUrl,
  readPersistenceV2SavedTabsSnapshot,
  seedSavedTabsFixture,
  test,
} from './helpers/extension'
import {
  createSelectionSeed,
  selectionSnapshotRestorationContent,
  titles,
} from './helpers/selection'

const scenarios = [
  {
    // `Reference` の alpha と charlie にまたがる。`Reading` の bravo は残る。
    name: 'parent category',
    deleteAll: 'Delete all tabs for "Reference"',
    createSeed: () => createSelectionSeed(false),
    remaining: [titles[0], titles[4], titles[5]],
  },
  {
    name: 'uncategorized domains',
    deleteAll: 'Delete all tabs for "Uncategorized domains"',
    createSeed: () => {
      const seed = createSelectionSeed(false)
      return {
        ...seed,
        persistence: {
          ...seed.persistence,
          collections: seed.persistence.collections.map(
            ({ groupId: _groupId, ...collection }) => collection,
          ),
          groups: [],
        },
      }
    },
    remaining: [titles[0], titles[4]],
  },
]

// 複数ドメインの削除が 1 回の commit と 1 件の Undo になる (#1277)。
for (const { createSeed, deleteAll, name, remaining } of scenarios) {
  test(`search "Delete all" removes only matches across domains in one commit and one Undo: ${name}`, async ({
    extensionId,
    page,
    serviceWorker,
  }) => {
    await seedSavedTabsFixture(serviceWorker, createSeed())
    await page.goto(
      getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=domain'),
    )
    const links = page.getByTestId('sortable-url-item').getByRole('link')
    await expect(links).toHaveCount(titles.length)
    const original = await readPersistenceV2SavedTabsSnapshot(serviceWorker)

    const search = page.getByPlaceholder('Search', { exact: true })
    await search.fill('tab')
    await expect(links).toHaveCount(4)
    await page.getByRole('button', { name: deleteAll, exact: true }).click()

    const undo = page.getByRole('button', { name: 'Undo', exact: true })
    await expect(undo).toHaveCount(1)
    await search.fill('')
    await expect(links).toHaveText(remaining)
    const deleted = await readPersistenceV2SavedTabsSnapshot(serviceWorker)
    expect(deleted.revision).toBe(Number(original.revision) + 1)
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(1)

    await undo.click()
    await expect(links).toHaveCount(titles.length)
    expect(
      selectionSnapshotRestorationContent(
        await readPersistenceV2SavedTabsSnapshot(serviceWorker),
      ),
    ).toEqual(selectionSnapshotRestorationContent(original))
  })
}
