import { expect, it, vi } from 'vitest'

import {
  repairSavedTabsData,
  repairSavedTabsOrderAfterUpdate,
} from './persistenceRepair'

const mocks = vi.hoisted(() => {
  const ready = vi.fn(async () => undefined)
  return {
    ready,
    repair: vi.fn(async () => undefined),
    repairOrder: vi.fn(async () => true),
    runtime: { bootstrap: { ready } },
  }
})
vi.mock(
  '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime',
  () => ({ getPersistenceBootstrapRuntime: () => mocks.runtime }),
)
vi.mock(
  '@/contexts/saved-tabs/infrastructure/composition/repairSavedTabs',
  () => ({ repairSavedTabs: mocks.repair }),
)
vi.mock(
  '@/contexts/saved-tabs/infrastructure/composition/repairSavedTabsOrder',
  () => ({ repairSavedTabsOrder: mocks.repairOrder }),
)

it('本番の保存先を修復する', async () => {
  await repairSavedTabsData()

  expect(mocks.repair).toHaveBeenCalledExactlyOnceWith(mocks.runtime)
})

it('更新後の並び順の修復は、保存データの準備が終わってから始める', async () => {
  const pending = Promise.withResolvers<undefined>()
  mocks.ready.mockReturnValueOnce(pending.promise)
  const repaired = repairSavedTabsOrderAfterUpdate()
  await Promise.resolve()
  expect(mocks.repairOrder).not.toHaveBeenCalled()

  pending.resolve(undefined)
  await expect(repaired).resolves.toBe(true)
  expect(mocks.repairOrder).toHaveBeenCalledExactlyOnceWith(mocks.runtime)
})
