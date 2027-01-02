import {
  createCustomCollectionFixture,
  createMembershipFixture,
  createUrlFixture,
} from '@/test/fixtures/persistenceBrowserFixtures'

import {
  createBaseSeed,
  expect,
  getExtensionUrl,
  readPersistenceV2SavedTabsSnapshot,
  seedSavedTabsFixture,
} from './helpers/extension'
import {
  allowUnpackedReload,
  updateExtension,
} from './helpers/extension-update'
import { test } from './helpers/native-tab-title'

const savedAt = 1_700_000_000_000

/** 検索中の並べ替えで番号が重なった、更新前の保存データ (#1316)。 */
const createOverlappingSeed = () => ({
  persistence: {
    categories: [],
    collections: [
      createCustomCollectionFixture('project-a', 'Alpha', savedAt, 0),
      createCustomCollectionFixture('project-b', 'Bravo', savedAt, 1),
      createCustomCollectionFixture('project-c', 'Charlie', savedAt, 0),
    ],
    groups: [],
    memberships: [
      createMembershipFixture('project-a', 'url-a', savedAt, 0),
      createMembershipFixture('project-a', 'url-b', savedAt, 1),
      createMembershipFixture('project-a', 'url-c', savedAt, 0),
      // 番号が重なっていない一覧は、間隔があってもそのまま残る。
      createMembershipFixture('project-b', 'url-a', savedAt, 1024),
      createMembershipFixture('project-b', 'url-b', savedAt, 2048),
    ],
    urls: ['a', 'b', 'c'].map((name) =>
      createUrlFixture(
        `url-${name}`,
        `https://${name}.example.test/`,
        `Page ${name}`,
        savedAt,
      ),
    ),
  },
  storage: createBaseSeed(),
})

test.describe('saved order across extension updates', () => {
  test.use({ pregrantNativeTitle: true })

  test('an update separates overlapping Custom orders once and keeps everything else', async ({
    extensionArtifact,
    extensionContext,
    extensionId,
    serviceWorker,
  }) => {
    await seedSavedTabsFixture(serviceWorker, createOverlappingSeed())
    await allowUnpackedReload(extensionContext)
    const readSnapshot = async () => {
      const page = await extensionContext.newPage()
      try {
        await page.goto(getExtensionUrl(extensionId, 'icon/128.png'))
        return await readPersistenceV2SavedTabsSnapshot(page)
      } finally {
        await page.close()
      }
    }
    const before = await readSnapshot()

    const updated = await updateExtension(
      extensionContext,
      extensionArtifact,
      serviceWorker,
      '99.0.1',
    )
    await expect
      .poll(async () => (await readSnapshot()).revision)
      .toBe(Number(before.revision) + 1)
    const repaired = await readSnapshot()
    const projectOrder = new Map([
      ['project-a', 0],
      ['project-b', 2],
      ['project-c', 1],
    ])
    const urlOrder = new Map([
      ['url-a', 0],
      ['url-b', 2],
      ['url-c', 1],
    ])
    expect(repaired.collections).toEqual(
      before.collections.map((collection) => ({
        ...collection,
        sortOrder: projectOrder.get(collection.id) ?? collection.sortOrder,
      })),
    )
    expect(
      repaired.memberships.filter(
        ({ collectionId }) => collectionId === 'project-a',
      ),
    ).toEqual(
      before.memberships
        .filter(({ collectionId }) => collectionId === 'project-a')
        .map((membership) => ({
          ...membership,
          sortOrder: urlOrder.get(membership.urlId),
        })),
    )
    expect(
      repaired.memberships.filter(
        ({ collectionId }) => collectionId !== 'project-a',
      ),
    ).toEqual(
      before.memberships.filter(
        ({ collectionId }) => collectionId !== 'project-a',
      ),
    )
    expect(repaired.urls).toEqual(before.urls)

    // 直した後の更新では、もう何も書き換えない。
    await updateExtension(
      extensionContext,
      extensionArtifact,
      updated,
      '99.0.2',
    )
    const page = await extensionContext.newPage()
    await page.goto(
      getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=custom'),
    )
    await expect(
      page.getByRole('heading', { name: /^(Alpha|Bravo|Charlie)$/u }),
    ).toHaveText(['Alpha', 'Charlie', 'Bravo'])
    expect(await readSnapshot()).toEqual(repaired)
  })
})
