import { beforeEach, describe, expect, it, vi } from 'vitest'

import { repairSavedTabsData } from './persistenceRepair'

const mocks = vi.hoisted(() => ({
  exportData: vi.fn(async () => undefined),
  repair: vi.fn(async () => undefined),
  runtime: {},
}))
vi.mock('./persistenceRecoveryExport', () => ({
  exportSavedTabsRecoveryData: mocks.exportData,
}))
vi.mock(
  '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime',
  () => ({ getPersistenceBootstrapRuntime: () => mocks.runtime }),
)
vi.mock(
  '@/contexts/saved-tabs/infrastructure/composition/repairSavedTabs',
  () => ({ repairSavedTabs: mocks.repair }),
)

describe('repairSavedTabsData', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('修復前のデータを書き出してから修復する', async () => {
    await repairSavedTabsData()

    expect(mocks.repair).toHaveBeenCalledExactlyOnceWith(mocks.runtime)
    expect(mocks.exportData).toHaveBeenCalledBefore(mocks.repair)
  })

  it('書き出しに失敗したら、修復せずデータを変えない', async () => {
    const failure = new Error('export failed')
    mocks.exportData.mockRejectedValueOnce(failure)

    await expect(repairSavedTabsData()).rejects.toBe(failure)
    expect(mocks.repair).not.toHaveBeenCalled()
  })
})
