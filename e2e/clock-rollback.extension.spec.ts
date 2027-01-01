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

const HOUR_MS = 3_600_000
const domain = 'clock-rollback.example.test'
const savedUrl = `https://${domain}/saved`
const otherUrl = `https://${domain}/other`

const createPersistence = (savedAt: number) => ({
  ...createEmptyPersistenceFixture(),
  collections: [createDomainCollectionFixture('site', domain, savedAt)],
  memberships: [
    createMembershipFixture('site', 'saved', savedAt),
    createMembershipFixture('site', 'other', savedAt, 1),
  ],
  urls: [
    createUrlFixture('saved', savedUrl, 'Saved page', savedAt),
    createUrlFixture('other', otherUrl, 'Other page', savedAt),
  ],
})

const createStorage = () =>
  createBaseSeed({
    userSettings: {
      ...defaultUserSettings,
      clickBehavior: 'saveCurrentTab',
      language: 'en',
    },
  })

test('saving a URL again after a fast clock is corrected keeps the list readable', async ({
  extensionContext,
  extensionId,
  serviceWorker,
}) => {
  // 時計が1時間進んでいる間に保存した状態から、正しい時刻で保存し直す。
  const aheadAt = Date.now() + HOUR_MS
  await seedSavedTabsFixture(serviceWorker, {
    persistence: createPersistence(aheadAt),
    storage: createStorage(),
  })
  await extensionContext.route(`https://${domain}/**`, async (route) =>
    route.fulfill({
      body: '<!doctype html><title>Saved again</title>',
      contentType: 'text/html',
    }),
  )
  const web = await extensionContext.newPage()
  await web.goto(savedUrl)
  await triggerToolbarAction(extensionContext, web, extensionId)
  await expect
    .poll(async () =>
      (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).urls.find(
        ({ id }) => id === 'saved',
      ),
    )
    .toMatchObject({
      firstSavedAt: aheadAt,
      lastSavedAt: aheadAt,
      title: 'Saved again',
    })

  const saved = await extensionContext.newPage()
  await saved.goto(
    getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=domain'),
  )
  const items = saved.getByTestId('sortable-url-item')
  await expect(items).toHaveCount(2)
  await expect(items.filter({ hasText: 'Saved again' })).toHaveCount(1)
  await expect(saved.getByText('Storage recovery required')).toHaveCount(0)
})

test('a list with reversed timestamps can be repaired from the recovery notice without losing a URL', async ({
  extensionContext,
  extensionId,
  serviceWorker,
}) => {
  const savedAt = Date.now() - HOUR_MS
  const persistence = createPersistence(savedAt)
  await seedSavedTabsFixture(serviceWorker, {
    persistence: {
      ...persistence,
      collections: persistence.collections.map((collection) => ({
        ...collection,
        updatedAt: savedAt - 5000,
      })),
      urls: persistence.urls.map((url) => ({
        ...url,
        lastSavedAt: savedAt - 5000,
        updatedAt: savedAt - 5000,
      })),
    },
    storage: createStorage(),
  })
  const saved = await extensionContext.newPage()
  await saved.goto(
    getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=domain'),
  )
  const notice = saved.getByRole('alert').filter({
    hasText: 'Storage recovery required',
  })
  await expect(notice).toBeVisible()

  const repair = notice.getByRole('button', { name: 'File saved, repair data' })
  await expect(repair).toBeDisabled()
  const [download] = await Promise.all([
    saved.waitForEvent('download'),
    notice
      .getByRole('button', { name: 'Export saved-tab recovery data' })
      .click(),
  ])
  expect(download.suggestedFilename()).toMatch(
    /^tabbin-saved-tabs-recovery-.*\.json$/,
  )
  expect(await download.failure()).toBeNull()
  await repair.click()

  await expect(notice).toHaveCount(0)
  const items = saved.getByTestId('sortable-url-item')
  await expect(items).toHaveCount(2)
  await saved.reload()
  await expect(items).toHaveCount(2)
  await expect(notice).toHaveCount(0)
  const { urls } = await readPersistenceV2SavedTabsSnapshot(serviceWorker)
  expect(
    Object.fromEntries(urls.map(({ lastSavedAt, url }) => [url, lastSavedAt])),
  ).toEqual({ [otherUrl]: savedAt, [savedUrl]: savedAt })
})
