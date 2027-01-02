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

const KEYWORDS = ['alpha', 'beta', 'gamma']

test('keeps the existing keywords when one is added after renaming a child category', async ({
  extensionId,
  page,
  serviceWorker,
}, testInfo) => {
  const now = Date.now()
  await seedSavedTabsFixture(serviceWorker, {
    persistence: {
      categories: [
        {
          collectionId: 'site-1',
          createdAt: now,
          id: 'category-docs',
          keywords: KEYWORDS,
          name: 'Docs',
          sortOrder: 0,
          updatedAt: now,
        },
      ],
      collections: [
        createDomainCollectionFixture('site-1', 'example.com', now),
      ],
      groups: [],
      memberships: [createMembershipFixture('site-1', 'url-1', now)],
      urls: [
        createUrlFixture(
          'url-1',
          'https://example.com/delta',
          'Delta page',
          now,
        ),
      ],
    },
    storage: createBaseSeed({
      userSettings: { ...defaultUserSettings, language: 'ja' },
    }),
  })
  const capture = async (name: string) => {
    const path = testInfo.outputPath(`${name}.png`)
    await page.screenshot({ animations: 'disabled', path })
    await testInfo.attach(name, { contentType: 'image/png', path })
  }
  const readCategories = async () =>
    (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).categories.map(
      ({ id, keywords, name }) => ({ id, keywords, name }),
    )

  await page.goto(
    getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=domain'),
  )
  await page.getByRole('button', { name: /子カテゴリ管理/ }).click()
  const dialog = page.getByRole('dialog')
  const shownKeywords = dialog.getByRole('button', {
    name: /^キーワード .+ を削除$/,
  })
  const deleteLabels = (keywords: readonly string[]) =>
    keywords.map((keyword) => `キーワード ${keyword} を削除`)
  const expectKeywords = async (keywords: readonly string[]) =>
    expect
      .poll(async () =>
        shownKeywords.evaluateAll((buttons) =>
          buttons.map((button) => button.getAttribute('aria-label')),
        ),
      )
      .toEqual(deleteLabels(keywords))
  await expectKeywords(KEYWORDS)

  await dialog.getByRole('button', { name: '子カテゴリ名を変更' }).click()
  const nameInput = dialog.locator('input[data-rename-input]')
  await nameInput.fill('Guides')
  await nameInput.press('Enter')
  await expect(dialog.getByRole('combobox')).toHaveText('Guides')
  await expect
    .poll(readCategories)
    .toEqual([{ id: 'category-docs', keywords: KEYWORDS, name: 'Guides' }])
  await capture('after-rename')
  await expectKeywords(KEYWORDS)

  const keywordInput = dialog.locator('#keyword-input')
  await keywordInput.fill('delta')
  await keywordInput.press('Enter')
  await expectKeywords([...KEYWORDS, 'delta'])
  await capture('after-add')
  await expect.poll(readCategories).toEqual([
    {
      id: 'category-docs',
      keywords: [...KEYWORDS, 'delta'],
      name: 'Guides',
    },
  ])

  // 足したキーワードに一致するページが、改名後の子カテゴリに分類されて見える。
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Delta page')).toBeVisible()
  await capture('after-close')

  await page.reload()
  await page.getByRole('button', { name: /子カテゴリ管理/ }).click()
  await expectKeywords([...KEYWORDS, 'delta'])
})
