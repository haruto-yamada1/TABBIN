import { describe, expect, expectTypeOf, it, vi } from 'vitest'

import { restrictPersistenceUnitOfWork } from './PersistenceV2UnitOfWorkPort'
import type {
  OwnedPersistenceUnitOfWork,
  SavedTabsUnitOfWork,
  PersistenceV2WritePlan,
  PersistenceV2UnitOfWorkPort,
} from './PersistenceV2UnitOfWorkPort'

describe('owned persistence writer', () => {
  it('rejects cross-context plans at the type boundary', () => {
    type SavedTabsPlan = Parameters<SavedTabsUnitOfWork['commit']>[0]
    expectTypeOf<{
      urls: { delete: string[] }
      conversations: { delete: string[] }
    }>().not.toExtend<SavedTabsPlan>()
    expectTypeOf<{
      urls: { delete: string[] }
      analyticsViews: { delete: string[] }
    }>().not.toExtend<SavedTabsPlan>()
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

  it.each(['__proto__', 'constructor', 'prototype'])(
    'rejects the special own key %s before delegation',
    async (key) => {
      const commit = vi
        .fn<PersistenceV2UnitOfWorkPort['commit']>()
        .mockResolvedValue({ changedScopes: ['analyticsViews'], revision: 2 })
      const writer = restrictPersistenceUnitOfWork({ commit }, [
        'analyticsViews',
      ])
      const plan = { analyticsViews: { delete: ['view'] } }
      Object.defineProperty(plan, key, {
        configurable: true,
        enumerable: true,
        value: { urls: { delete: ['url'] } },
      })

      await expect(writer.commit(plan)).rejects.toThrow(
        'outside the owned stores',
      )
      expect(commit).not.toHaveBeenCalled()
    },
  )

  it('rejects Proxy plans without invoking accessor values', async () => {
    const commit = vi
      .fn<PersistenceV2UnitOfWorkPort['commit']>()
      .mockResolvedValue({ changedScopes: ['analyticsViews'], revision: 2 })
    const writer = restrictPersistenceUnitOfWork({ commit }, ['analyticsViews'])
    const getter = vi.fn(() => ({ delete: ['view'] }))
    const target = {}
    Object.defineProperty(target, 'analyticsViews', {
      configurable: true,
      enumerable: true,
      get: getter,
    })
    await expect(writer.commit(target)).rejects.toThrow('data properties')
    const proxy = new Proxy(target, {
      getOwnPropertyDescriptor: (object, key) =>
        key === 'analyticsViews'
          ? undefined
          : Reflect.getOwnPropertyDescriptor(object, key),
    })

    await expect(writer.commit(proxy)).rejects.toThrow('data properties')
    expect(getter).not.toHaveBeenCalled()
    expect(commit).not.toHaveBeenCalled()
  })

  it('rejects custom prototypes without traversing a Proxy chain', async () => {
    const commit = vi.fn<PersistenceV2UnitOfWorkPort['commit']>()
    const writer = restrictPersistenceUnitOfWork({ commit }, ['analyticsViews'])
    const inspectParent = vi.fn(() => null)
    const parent = new Proxy({}, { getPrototypeOf: inspectParent })
    const plan = new Proxy({}, { getPrototypeOf: () => parent })

    await expect(writer.commit(plan)).rejects.toThrow(
      'outside the owned stores',
    )
    expect(inspectParent).not.toHaveBeenCalled()
    expect(commit).not.toHaveBeenCalled()
  })

  it('accepts only owned data descriptors even when a Proxy conceals a store', async () => {
    const commit = vi
      .fn<PersistenceV2UnitOfWorkPort['commit']>()
      .mockResolvedValue({ changedScopes: ['analyticsViews'], revision: 2 })
    const writer = restrictPersistenceUnitOfWork({ commit }, ['analyticsViews'])
    const plan = { analyticsViews: { delete: ['view'] } }
    Reflect.set(plan, 'urls', { delete: ['url'] })
    const get = vi.fn(Reflect.get)
    const proxy = new Proxy(plan, { get, ownKeys: () => ['analyticsViews'] })

    await writer.commit(proxy)
    expect(get).not.toHaveBeenCalled()
    const [snapshot] = commit.mock.calls[0] ?? []
    expect(snapshot).toEqual({ analyticsViews: plan.analyticsViews })
    if (!snapshot) {
      throw new Error('No snapshot committed')
    }
    expect(Reflect.getPrototypeOf(snapshot)).toBeNull()
    expect(snapshot.urls).toBeUndefined()
  })

  it.each([Symbol('store'), 'unknown', 'urls'])(
    'rejects a non-enumerable unowned key %s',
    async (key) => {
      const commit = vi.fn<PersistenceV2UnitOfWorkPort['commit']>()
      const writer = restrictPersistenceUnitOfWork({ commit }, [
        'analyticsViews',
      ])
      const plan = Object.defineProperty({}, key, {
        value: { delete: ['url'] },
      })
      await expect(writer.commit(plan)).rejects.toThrow(
        'outside the owned stores',
      )
      expect(commit).not.toHaveBeenCalled()
    },
  )

  it('rejects inherited store keys that the commit path would read', async () => {
    const commit = vi
      .fn<PersistenceV2UnitOfWorkPort['commit']>()
      .mockResolvedValue({ changedScopes: ['analyticsViews'], revision: 2 })
    const writer = restrictPersistenceUnitOfWork({ commit }, ['analyticsViews'])
    const inherited = { analyticsViews: { delete: ['view'] } }
    Object.setPrototypeOf(inherited, { urls: { delete: ['url'] } })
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
