import { describe, expect, it, vi } from 'vitest'

import type { AnalyticsViewsDataPlane } from '@/contexts/analytics/application/ports/AnalyticsReadPorts'
import {
  createSavedAnalyticsViewsService,
  createSavedAnalyticsViewWithIdentity,
} from '@/contexts/analytics/application/services/SavedAnalyticsViewsService'
import { getDefaultAnalyticsQuery } from '@/contexts/analytics/domain/analytics'

/** 注入した時計とIDで保存ビューを生成できることを固定する。 */
describe('SavedAnalyticsViewsService', () => {
  it('creates a view from the injected clock and ID', () => {
    const view = createSavedAnalyticsViewWithIdentity({
      id: 'view-1',
      name: 'Weekly',
      now: 1_700_000_000_000,
      query: getDefaultAnalyticsQuery(),
    })
    expect(view).toMatchObject({
      createdAt: 1_700_000_000_000,
      id: 'view-1',
      name: 'Weekly',
      updatedAt: 1_700_000_000_000,
    })
  })

  it('loads only records with a valid persisted query', async () => {
    const stored = createSavedAnalyticsViewWithIdentity({
      id: 'view-1',
      name: 'Weekly',
      now: 100,
      query: getDefaultAnalyticsQuery(),
    })
    const dataPlane: AnalyticsViewsDataPlane = {
      readValues: async () => [
        stored,
        {
          id: 'broken',
          name: 'Broken',
          createdAt: 1,
          updatedAt: 1,
          query: { schemaVersion: 99 },
        },
        'not-a-record',
      ],
      changeValues: async () => {},
    }
    await expect(
      createSavedAnalyticsViewsService(dataPlane).load(),
    ).resolves.toEqual([stored])
  })

  it('saves normalized views and removes only the requested view', async () => {
    const first = createSavedAnalyticsViewWithIdentity({
      id: 'view-1',
      name: 'Weekly',
      now: 100,
      query: getDefaultAnalyticsQuery(),
    })
    const second = createSavedAnalyticsViewWithIdentity({
      id: 'view-2',
      name: 'Monthly',
      now: 200,
      query: getDefaultAnalyticsQuery(),
    })
    const changeValues = vi.fn<AnalyticsViewsDataPlane['changeValues']>()
    const dataPlane: AnalyticsViewsDataPlane = {
      readValues: async () => [first, second],
      changeValues,
    }
    const service = createSavedAnalyticsViewsService(dataPlane)
    await service.save([first, second])
    expect(changeValues).toHaveBeenCalledWith({ put: [first, second] })
    await service.remove('view-1')
    expect(changeValues).toHaveBeenLastCalledWith({ delete: ['view-1'] })
  })
})
