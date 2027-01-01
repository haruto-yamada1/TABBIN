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

const savedAt = 1_700_000_000_000
const domain = 'undo-resave.example.test'
const deletedUrl = `https://${domain}/deleted`
const keptUrl = `https://${domain}/kept`

const createPersistence = () => ({
  ...createEmptyPersistenceFixture(),
  collections: [createDomainCollectionFixture('site', domain, savedAt)],
  memberships: [
    createMembershipFixture('site', 'deleted', savedAt),
    createMembershipFixture('site', 'kept', savedAt, 1),
  ],
  urls: [
    createUrlFixture('deleted', deletedUrl, 'Deleted page', savedAt),
    createUrlFixture('kept', keptUrl, 'Kept page', savedAt),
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

test('undoing a deletion after saving the same URL again keeps the list readable with one entry', async ({
  extensionContext,
  extensionId,
  serviceWorker,
}) => {
  await seedSavedTabsFixture(serviceWorker, {
    persistence: createPersistence(),
    storage: createStorage(),
  })
  await extensionContext.route(`https://${domain}/**`, async (route) =>
    route.fulfill({
      body: '<!doctype html><title>Deleted page</title>',
      contentType: 'text/html',
    }),
  )
  const web = await extensionContext.newPage()
  await web.goto(deletedUrl)
  const saved = await extensionContext.newPage()
  await saved.goto(
    getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=domain'),
  )
  const items = saved.getByTestId('sortable-url-item')
  await expect(items).toHaveCount(2)

  const target = items.filter({ hasText: 'Deleted page' })
  await target.hover()
  await target.getByRole('button', { name: 'Delete tab: Deleted page' }).click()
  await expect(items).toHaveCount(1)
  // 通知にポインターを合わせている間は、「元に戻す」が消えない。
  const undo = saved.getByRole('button', { exact: true, name: 'Undo' })
  await undo.hover()
  await web.bringToFront()
  await triggerToolbarAction(extensionContext, web, extensionId)
  await expect
    .poll(
      async () =>
        (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).urls.length,
    )
    .toBe(2)
  await saved.bringToFront()
  await undo.click()
  await expect(saved.getByText('Restored saved data')).toBeVisible()

  await expect(items).toHaveCount(2)
  await saved.reload()
  await expect(items).toHaveCount(2)
  await expect(items.filter({ hasText: 'Deleted page' })).toHaveCount(1)
  await expect(items.filter({ hasText: 'Kept page' })).toHaveCount(1)
  await expect(saved.getByText('Storage recovery required')).toHaveCount(0)
  const snapshot = await readPersistenceV2SavedTabsSnapshot(serviceWorker)
  expect(snapshot.urls).toHaveLength(2)
  expect(new Set(snapshot.urls.map(({ url }) => url))).toEqual(
    new Set([deletedUrl, keptUrl]),
  )
})

test('undoing a deletion keeps a different URL saved on the same site afterwards', async ({
  extensionContext,
  extensionId,
  serviceWorker,
}) => {
  await seedSavedTabsFixture(serviceWorker, {
    persistence: createPersistence(),
    storage: createStorage(),
  })
  await extensionContext.route(`https://${domain}/**`, async (route) =>
    route.fulfill({
      body: '<!doctype html><title>Later page</title>',
      contentType: 'text/html',
    }),
  )
  const web = await extensionContext.newPage()
  await web.goto(`https://${domain}/later`)
  const saved = await extensionContext.newPage()
  await saved.goto(
    getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=domain'),
  )
  const items = saved.getByTestId('sortable-url-item')
  await expect(items).toHaveCount(2)

  const target = items.filter({ hasText: 'Deleted page' })
  await target.hover()
  await target.getByRole('button', { name: 'Delete tab: Deleted page' }).click()
  await expect(items).toHaveCount(1)
  // 通知にポインターを合わせている間は、「元に戻す」が消えない。
  const undo = saved.getByRole('button', { exact: true, name: 'Undo' })
  await undo.hover()
  await web.bringToFront()
  await triggerToolbarAction(extensionContext, web, extensionId)
  await expect
    .poll(
      async () =>
        (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).urls.length,
    )
    .toBe(2)
  await saved.bringToFront()
  await undo.click()
  await expect(saved.getByText('Restored saved data')).toBeVisible()

  const titles = [/Deleted page/, /Kept page/, /Later page/]
  await expect(items).toHaveText(titles)
  await saved.reload()
  await expect(items).toHaveText(titles)
})

test('a list that already contains a duplicated URL can be repaired from the recovery notice', async ({
  extensionContext,
  extensionId,
  serviceWorker,
}) => {
  const persistence = createPersistence()
  await seedSavedTabsFixture(serviceWorker, {
    persistence: {
      ...persistence,
      urls: [
        ...persistence.urls,
        createUrlFixture('resaved', deletedUrl, 'Deleted page', savedAt + 1),
      ],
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
  const download = saved.waitForEvent('download')
  await notice
    .getByRole('button', { name: 'Export saved-tab recovery data' })
    .click()
  expect((await download).suggestedFilename()).toMatch(
    /^tabbin-saved-tabs-recovery-.*\.json$/,
  )
  await expect(repair).toBeEnabled()
  await expect(notice).toBeVisible()
  await repair.click()

  await expect(notice).toHaveCount(0)
  const items = saved.getByTestId('sortable-url-item')
  await expect(items).toHaveCount(2)
  await saved.reload()
  await expect(items).toHaveCount(2)
  await expect(notice).toHaveCount(0)
  const snapshot = await readPersistenceV2SavedTabsSnapshot(serviceWorker)
  expect(snapshot.urls).toHaveLength(2)
  expect(new Set(snapshot.urls.map(({ url }) => url))).toEqual(
    new Set([deletedUrl, keptUrl]),
  )
})

test('a saved URL that an earlier undo removed from every list can be put back from the notice', async ({
  extensionContext,
  extensionId,
  serviceWorker,
}) => {
  const hiddenUrl = `https://${domain}/hidden`
  const persistence = createPersistence()
  await seedSavedTabsFixture(serviceWorker, {
    persistence: {
      ...persistence,
      // 修正前の「元に戻す」は、所属をすべて外して URL の記録だけを残した (#1273)。
      urls: [
        ...persistence.urls,
        createUrlFixture('hidden', hiddenUrl, 'Hidden page', savedAt),
      ],
    },
    storage: createStorage(),
  })
  const saved = await extensionContext.newPage()
  await saved.goto(
    getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=domain'),
  )
  const items = saved.getByTestId('sortable-url-item')
  const notice = saved.getByRole('region', {
    name: 'Saved URLs missing from the lists',
  })
  await expect(notice).toContainText('Saved URLs missing from the lists: 1')
  await expect(items).toHaveCount(2)
  await notice.getByText('Show URLs').click()
  await expect(notice.getByText(hiddenUrl)).toBeVisible()

  // 「あとで」では何も書き換えず、次に開いたときにもう一度知らせる。
  await notice.getByRole('button', { name: 'Later' }).click()
  await expect(notice).toHaveCount(0)
  expect(
    (await readPersistenceV2SavedTabsSnapshot(serviceWorker)).memberships,
  ).toHaveLength(2)
  await saved.reload()
  await notice.getByRole('button', { name: 'Put back in the lists' }).click()

  await expect(notice).toContainText('URLs put back in the lists: 1')
  await expect(items).toHaveText([/Deleted page/, /Kept page/, /Hidden page/])
  await saved.reload()
  await expect(items).toHaveCount(3)
  await expect(notice).toHaveCount(0)
  await saved.goto(
    getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=custom'),
  )
  await expect(saved.getByText('Hidden page')).toBeVisible()
})
