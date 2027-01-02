import {
  createCustomCollectionFixture,
  createExamplePersistenceFixture,
  createMembershipFixture,
} from '@/test/fixtures/persistenceBrowserFixtures'

import { createBaseSeed, defaultUserSettings } from './extension'

export const createSidePanelFixture = () => {
  const now = Date.now()
  const base = createExamplePersistenceFixture(now)
  return {
    storage: createBaseSeed({
      userSettings: { ...defaultUserSettings, language: 'ja' },
    }),
    persistence: {
      ...base,
      collections: [
        ...base.collections,
        createCustomCollectionFixture('project', '参考資料', now),
      ],
      memberships: [
        ...base.memberships,
        createMembershipFixture('project', 'url-example', now),
      ],
    },
  }
}
