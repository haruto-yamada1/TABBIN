import { expect, it, vi } from 'vitest'

import { repairSavedTabsData } from './persistenceRepair'

const mocks = vi.hoisted(() => ({
  repair: vi.fn(async () => undefined),
  runtime: {},
}))
vi.mock(
  '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime',
  () => ({ getPersistenceBootstrapRuntime: () => mocks.runtime }),
)
vi.mock(
  '@/contexts/saved-tabs/infrastructure/composition/repairSavedTabs',
  () => ({ repairSavedTabs: mocks.repair }),
)

it('本番の保存先を修復する', async () => {
  await repairSavedTabsData()

  expect(mocks.repair).toHaveBeenCalledExactlyOnceWith(mocks.runtime)
})
