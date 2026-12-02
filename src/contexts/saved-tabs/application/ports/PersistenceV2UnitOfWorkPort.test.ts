import { describe, expect, expectTypeOf, it, vi } from 'vitest'

import { restrictPersistenceUnitOfWork } from './PersistenceV2UnitOfWorkPort'
import type {
  OwnedPersistenceUnitOfWork,
  PersistenceV2WritePlan,
  PersistenceV2UnitOfWorkPort,
} from './PersistenceV2UnitOfWorkPort'

describe('owned persistence writer', () => {
  it('rejects cross-context plans at the type boundary', () => {
    type AnalyticsPlan = Parameters<
      OwnedPersistenceUnitOfWork<'analyticsViews'>['commit']
    >[0]
    expectTypeOf<{
      urls: NonNullable<PersistenceV2WritePlan['urls']>
    }>().not.toExtend<AnalyticsPlan>()
    expectTypeOf<{
      analyticsViews: NonNullable<PersistenceV2WritePlan['analyticsViews']>
    }>().toExtend<AnalyticsPlan>()
  })

  it('forwards only allowed plans and rejects untyped extra keys before writing', async () => {
    const commit = vi
      .fn<PersistenceV2UnitOfWorkPort['commit']>()
      .mockResolvedValue({ changedScopes: ['analyticsViews'], revision: 2 })
    const writer = restrictPersistenceUnitOfWork({ commit }, ['analyticsViews'])
    const plan = { analyticsViews: { delete: ['view'] } }
    await expect(writer.commit(plan, { expectedRevision: 1 })).resolves.toEqual(
      { changedScopes: ['analyticsViews'], revision: 2 },
    )
    expect(commit).toHaveBeenCalledExactlyOnceWith(plan, {
      expectedRevision: 1,
    })
    const hostilePlan = { ...plan }
    Reflect.set(hostilePlan, 'urls', { delete: ['url'] })
    await expect(writer.commit(hostilePlan)).rejects.toThrow(
      'outside the owned stores',
    )
    expect(commit).toHaveBeenCalledTimes(1)
  })

  it('rejects inherited store keys that the commit path would read', async () => {
    const commit = vi
      .fn<PersistenceV2UnitOfWorkPort['commit']>()
      .mockResolvedValue({ changedScopes: ['analyticsViews'], revision: 2 })
    const writer = restrictPersistenceUnitOfWork({ commit }, ['analyticsViews'])
    const inherited = Object.create({ urls: { delete: ['url'] } }) as {
      analyticsViews: { delete: string[] }
    }
    inherited.analyticsViews = { delete: ['view'] }
    await expect(writer.commit(inherited)).rejects.toThrow(
      'outside the owned stores',
    )
    expect(commit).not.toHaveBeenCalled()
  })

  it('delegates a snapshot so later plan mutation cannot add stores', async () => {
    const commit = vi
      .fn<PersistenceV2UnitOfWorkPort['commit']>()
      .mockResolvedValue({ changedScopes: ['analyticsViews'], revision: 2 })
    const writer = restrictPersistenceUnitOfWork({ commit }, ['analyticsViews'])
    const plan: { analyticsViews: { delete: string[] } } = {
      analyticsViews: { delete: ['view'] },
    }
    const pending = writer.commit(plan)
    Reflect.set(plan, 'urls', { delete: ['url'] })
    await expect(pending).resolves.toEqual({
      changedScopes: ['analyticsViews'],
      revision: 2,
    })
    expect(commit).toHaveBeenCalledExactlyOnceWith(
      { analyticsViews: { delete: ['view'] } },
      undefined,
    )
  })
})
