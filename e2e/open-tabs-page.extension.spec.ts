import {
  createBaseSeed,
  defaultUserSettings,
  expect,
  getExtensionUrl,
  readPersistenceV2SavedTabsSnapshot,
  seedStorage,
  test,
  waitForPersistenceV2Ready,
} from './helpers/extension'

test('開いているタブをドメイン・ウィンドウ別に確認し、選択したタブを保存する', async ({
  extensionContext,
  extensionId,
  page,
  serviceWorker,
}, testInfo) => {
  await seedStorage(
    serviceWorker,
    createBaseSeed({
      userSettings: { ...defaultUserSettings, language: 'ja' },
    }),
  )
  await waitForPersistenceV2Ready(serviceWorker)
  const kept = 'https://docs.example.test/guide'
  const closed = 'https://docs.example.test/reference'
  const other = 'https://journal.example.test/notes'
  const titles = new Map([
    [kept, 'デザインガイド'],
    [closed, 'コンポーネント一覧'],
    [other, 'プロジェクトの記録'],
  ])
  await extensionContext.route('https://*.example.test/**', async (route) => {
    await route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><title>${titles.get(route.request().url()) ?? 'test'}</title>`,
    })
  })
  const first = await extensionContext.newPage()
  await first.goto(kept)
  const notes = await extensionContext.newPage()
  await notes.goto(other)
  await page.goto(
    getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=domain'),
  )
  const link = page.getByRole('link', { name: '開いているタブ', exact: true })
  await link.click()
  await expect(link).toHaveAttribute('aria-current', 'page')
  await expect(page).toHaveTitle('開いているタブ - TABBIN')
  const docs = page.getByRole('region', { name: 'docs.example.test' })
  await expect(docs.getByRole('listitem')).toHaveCount(1)
  await serviceWorker.evaluate(async (url) => {
    await chrome.windows.create({ url, focused: false })
  }, closed)
  await expect(docs.getByRole('listitem')).toHaveCount(2)
  const group = docs.getByRole('checkbox', {
    name: '「docs.example.test」を選択',
  })
  const save = page.getByRole('button', { name: '保存', exact: true })
  const saveAndClose = page.getByRole('button', {
    name: '保存してタブを閉じる',
    exact: true,
  })
  const search = page.getByRole('searchbox')
  await expect(
    docs.getByRole('checkbox', { name: /コンポーネント一覧/ }),
  ).toBeEnabled()
  await group.click()
  await expect(page.getByText('2 件選択中')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('domain.png') })
  await page.getByRole('combobox', { name: '表示の切り替え' }).click()
  await page.getByRole('option', { name: 'ウィンドウごと' }).click()
  await expect(
    page.getByRole('heading', { name: /ウィンドウ \d+/ }),
  ).toHaveCount(2)
  await expect(page.getByText('2 件選択中')).toBeVisible()
  await search.fill('デザイン')
  await expect(saveAndClose).toBeDisabled()
  await page.getByRole('checkbox', { name: 'すべて選択' }).click()
  await save.click()
  const savedUrls = async () =>
    (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).urls
      .map((item) => item.url)
      .toSorted((a, b) => a.localeCompare(b))
  await expect.poll(savedUrls).toEqual([kept])
  await expect(save).toBeDisabled()
  expect(first.isClosed()).toBe(false)
  await search.clear()
  await page.getByRole('checkbox', { name: /コンポーネント一覧/ }).click()
  await page.screenshot({ path: testInfo.outputPath('window.png') })
  await saveAndClose.click()
  await expect.poll(savedUrls).toEqual([kept, closed])
  await expect(
    page.getByRole('checkbox', { name: /コンポーネント一覧/ }),
  ).toHaveCount(0)
  await expect(page.getByText(/保存 1 件.*閉鎖 1 件/)).toBeVisible()
  expect(first.isClosed()).toBe(false)
  expect(notes.isClosed()).toBe(false)
  await page.getByRole('button', { name: '「デザインガイド」に移動' }).click()
  await expect
    .poll(async () =>
      serviceWorker.evaluate(
        async (url) =>
          (await chrome.tabs.query({ active: true })).some(
            (tab) => tab.url === url,
          ),
        kept,
      ),
    )
    .toBe(true)
  await page.bringToFront()
  await page.getByRole('button', { name: 'サイドバーを小さくする' }).click()
  await page.setViewportSize({ width: 480, height: 720 })
  await expect(link).toBeVisible()
  await expect(
    page.getByRole('heading', { name: '開いているタブ' }),
  ).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('narrow.png') })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true)
})
