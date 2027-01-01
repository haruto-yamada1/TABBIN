import type { Locator, Page } from '@playwright/test'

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
  readStorage,
  seedSavedTabsFixture,
  test,
} from './helpers/extension'

const now = 1_700_000_000_000

const categoryFixture = (collectionId: string) => ({
  collectionId,
  createdAt: now,
  id: `${collectionId}:docs`,
  keywords: [],
  name: 'Docs',
  sortOrder: 0,
  updatedAt: now,
})

const createSeed = (viewMode: 'custom' | 'domain') => ({
  persistence: {
    categories: [categoryFixture('example'), categoryFixture('project')],
    collections: [
      {
        ...createDomainCollectionFixture('example', 'example.com', now),
        groupId: 'work',
      },
      createCustomCollectionFixture('project', 'Research', now, 1),
    ],
    groups: [
      {
        createdAt: now,
        id: 'work',
        name: 'Work',
        sortOrder: 0,
        updatedAt: now,
      },
    ],
    memberships: [
      {
        ...createMembershipFixture('example', 'url', now),
        categoryId: 'example:docs',
      },
      {
        ...createMembershipFixture('project', 'url', now),
        categoryId: 'project:docs',
      },
    ],
    urls: [createUrlFixture('url', 'https://example.com/', 'Saved', now)],
  },
  storage: createBaseSeed({ viewMode }),
})

/** ブラウザの IME と同じ順で、変換、確定の Enter、確定文字の入力を送る。 */
const convertAndConfirm = async (page: Page, text: string) => {
  const session = await page.context().newCDPSession(page)
  const enter = { code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 229 }
  await session.send('Input.imeSetComposition', {
    selectionEnd: text.length,
    selectionStart: text.length,
    text,
  })
  await session.send('Input.dispatchKeyEvent', { ...enter, type: 'rawKeyDown' })
  await session.send('Input.insertText', { text })
  await session.send('Input.dispatchKeyEvent', { ...enter, type: 'keyUp' })
  await session.detach()
}

/**
 * 2回に分けて変換してから、Enter で登録する。
 * 1回目の確定で登録や改名が起きると、入力欄が空になるか閉じるため続きを入力できない。
 */
const enterConvertedText = async (
  page: Page,
  input: Locator,
  parts: readonly [string, string] = ['仕事', 'メモ'],
) => {
  await input.fill('')
  await input.focus()
  await convertAndConfirm(page, parts[0])
  await expect(input).toHaveValue(parts[0])
  await convertAndConfirm(page, parts[1])
  await expect(input).toHaveValue(parts.join(''))
  await input.press('Enter')
}

const byTour = (page: Page, name: string) =>
  page.locator(`[data-tour="${name}"]`)

test('変換を確定する Enter では子カテゴリ・キーワード・親カテゴリを登録しない', async ({
  extensionId,
  page,
  serviceWorker,
}) => {
  await seedSavedTabsFixture(serviceWorker, createSeed('domain'))
  await page.goto(getExtensionUrl(extensionId, 'app.html#/saved-tabs'))
  const categoryNames = async () =>
    (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).categories
      .filter(({ collectionId }) => collectionId === 'example')
      .map(({ name }) => name as string)
      .toSorted()
  const groupNames = async () =>
    (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).groups
      .map(({ name }) => name as string)
      .toSorted()

  await page.getByRole('button', { name: 'Manage subcategories' }).click()
  await enterConvertedText(page, byTour(page, 'academy-child-create'))
  await expect.poll(categoryNames).toEqual(['Docs', '仕事メモ'])

  await enterConvertedText(page, byTour(page, 'academy-child-keywords'))
  await expect
    .poll(async () =>
      (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).categories
        .filter(({ collectionId }) => collectionId === 'example')
        .flatMap(({ keywords }) => keywords as string[]),
    )
    .toEqual(['仕事メモ'])

  await byTour(page, 'academy-child-rename-action').click()
  await enterConvertedText(page, byTour(page, 'academy-child-rename'), [
    '資料',
    '置き場',
  ])
  await expect.poll(categoryNames).toContain('資料置き場')
  expect(await categoryNames()).toHaveLength(2)
  await page.keyboard.press('Escape')

  await byTour(page, 'academy-parent-categories').click()
  await enterConvertedText(page, byTour(page, 'academy-parent-create'))
  await expect.poll(groupNames).toEqual(['Work', '仕事メモ'])
  await page.keyboard.press('Escape')

  await page
    .getByRole('button', { name: 'Manage parent categories for "Work"' })
    .click()
  await page.getByRole('button', { name: 'Rename parent category' }).click()
  await enterConvertedText(page, byTour(page, 'academy-parent-rename'), [
    '業務',
    '資料',
  ])
  await expect.poll(groupNames).toEqual(['仕事メモ', '業務資料'])
})

test('変換を確定する Enter ではプロジェクトとそのカテゴリ・キーワードを登録しない', async ({
  extensionId,
  page,
  serviceWorker,
}) => {
  await seedSavedTabsFixture(serviceWorker, createSeed('custom'))
  await page.goto(
    getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=custom'),
  )
  const readCustomProjects = async () =>
    (
      await readPersistenceV2SavedTabsSnapshot(serviceWorker)
    ).collections.filter(({ definition }) => definition.type === 'custom')
  const projectNames = async () =>
    (await readCustomProjects()).map(({ name }) => name as string).toSorted()

  await page.getByRole('button', { name: 'Manage category' }).click()
  await enterConvertedText(page, page.getByLabel('Category name'))
  await expect
    .poll(async () =>
      (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).categories
        .filter(({ collectionId }) => collectionId === 'project')
        .map(({ name }) => name as string),
    )
    .toEqual(['仕事メモ'])
  await page.keyboard.press('Escape')

  await page.getByRole('button', { exact: true, name: 'Manage' }).click()
  await enterConvertedText(page, page.getByLabel('Title keywords'))
  await enterConvertedText(page, page.getByLabel('URL keywords'))
  await enterConvertedText(page, page.getByLabel('Domain keywords'))
  await expect
    .poll(async () =>
      (await readCustomProjects()).map(
        ({ definition }) => definition.projectKeywords,
      ),
    )
    .toEqual([
      {
        domainKeywords: ['仕事メモ'],
        titleKeywords: ['仕事メモ'],
        urlKeywords: ['仕事メモ'],
      },
    ])
  await page.getByRole('button', { exact: true, name: 'Rename' }).click()
  await enterConvertedText(page, page.getByPlaceholder('e.g. Website redesign'))
  await expect.poll(projectNames).toEqual(['仕事メモ'])
  // 保存処理が終わるまで、ダイアログは閉じる操作を受け付けない。
  await expect(
    page.getByRole('button', { name: 'Delete project' }),
  ).toBeEnabled()
  await page.getByRole('button', { exact: true, name: 'Close' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()

  await page.getByRole('button', { name: 'Add project' }).click()
  await enterConvertedText(
    page,
    page.getByPlaceholder('e.g. Work, Research, Read later'),
    ['調査', '資料'],
  )
  await expect.poll(projectNames).toEqual(['仕事メモ', '調査資料'])
})

test('変換を確定する Enter では除外パターンとフォントサイズを保存しない', async ({
  extensionId,
  page,
  serviceWorker,
}) => {
  await seedSavedTabsFixture(serviceWorker, createSeed('domain'))
  await page.goto(getExtensionUrl(extensionId, 'app.html#/options'))
  const readSettings = async () =>
    (
      await readStorage<{
        userSettings: { excludePatterns: string[]; fontSizePercent?: number }
      }>(serviceWorker)
    ).userSettings

  await enterConvertedText(
    page,
    page.getByPlaceholder('e.g. chrome-extension://'),
  )
  await expect
    .poll(async () => (await readSettings()).excludePatterns)
    .toEqual(['about:', 'chrome-extension://', 'chrome://', '仕事メモ'])

  await enterConvertedText(page, page.getByLabel('Font size percentage'), [
    '12',
    '0',
  ])
  await expect
    .poll(async () => (await readSettings()).fontSizePercent)
    .toBe(120)
})
