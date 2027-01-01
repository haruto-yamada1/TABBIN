import {
  createCustomCollectionFixture,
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

const labels = {
  en: {
    duplicate: 'This category name already exists',
    manage: 'Manage category',
    name: 'Category name',
    tooLong: 'Category names must be 200 characters or fewer',
  },
  ja: {
    duplicate: 'このカテゴリ名は既に存在しています',
    manage: 'カテゴリ管理',
    name: 'カテゴリ名',
    tooLong: 'カテゴリ名は200文字以内で入力してください',
  },
} as const

for (const language of ['en', 'ja'] as const) {
  test(`reads a stored overlong category and rejects unusable names (${language})`, async ({
    extensionId,
    page,
    serviceWorker,
  }, testInfo) => {
    const now = Date.now()
    const storedName = 'very-long-category-'.repeat(16)
    const label = labels[language]
    await seedSavedTabsFixture(serviceWorker, {
      persistence: {
        categories: [storedName, 'Notes'].map((name, sortOrder) => ({
          collectionId: 'project-1',
          createdAt: now,
          id: `category-${sortOrder}`,
          keywords: [],
          name,
          sortOrder,
          updatedAt: now,
        })),
        collections: [
          createCustomCollectionFixture('project-1', 'Research', now),
        ],
        groups: [],
        memberships: [0, 1].map((index) => ({
          ...createMembershipFixture('project-1', `url-${index}`, now, index),
          categoryId: `category-${index}`,
        })),
        urls: [0, 1].map((index) =>
          createUrlFixture(
            `url-${index}`,
            `https://example.com/${index}`,
            `Saved page ${index}`,
            now,
          ),
        ),
      },
      storage: createBaseSeed({
        userSettings: { ...defaultUserSettings, language },
        viewMode: 'custom',
      }),
    })
    const capture = async (name: string) => {
      const path = testInfo.outputPath(`${name}-${language}.png`)
      await page.screenshot({ animations: 'disabled', path })
      await testInfo.attach(`${name}-${language}`, {
        contentType: 'image/png',
        path,
      })
    }
    const readNames = async () =>
      (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).categories
        .toSorted((left, right) => left.sortOrder - right.sortOrder)
        .map(({ name }) => name)

    await page.goto(
      getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=custom'),
    )
    await expect(page.getByTestId('project-url-item')).toHaveCount(2)
    await expect(
      page.getByRole('heading', { exact: true, name: storedName }),
    ).toBeVisible()
    await capture('overlong-category')

    await page.getByRole('button', { name: label.manage }).first().click()
    const dialog = page.getByRole('dialog')
    const input = dialog.getByLabel(label.name, { exact: true })
    await expect(input).toHaveValue(storedName)

    await input.fill('a'.repeat(201))
    await input.press('Enter')
    await expect(dialog.getByText(label.tooLong)).toBeVisible()
    await capture('rename-too-long')

    await input.fill('Notes')
    await input.press('Enter')
    await expect(dialog.getByText(label.duplicate)).toBeVisible()
    await capture('rename-duplicate')
    expect(await readNames()).toEqual([storedName, 'Notes'])

    await input.fill('Docs')
    await input.press('Enter')
    await expect(
      page.getByRole('heading', { exact: true, name: 'Docs' }),
    ).toBeVisible()
    expect(await readNames()).toEqual(['Docs', 'Notes'])

    await page.reload()
    await expect(page.getByTestId('project-url-item')).toHaveCount(2)
    await expect(
      page.getByRole('heading', { exact: true, name: 'Docs' }),
    ).toBeVisible()
  })
}
