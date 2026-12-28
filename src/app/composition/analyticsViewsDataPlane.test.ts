import { describe, expect, it, vi } from 'vitest'

import type { PersistenceLogicalSnapshot } from '@/contexts/saved-tabs/application/ports/PersistenceV2SnapshotReaderPort'

import { createIndexedDbAnalyticsViewsDataPlane } from './analyticsViewsDataPlane'

describe('analyticsViewsDataPlane', () => {
  it('reads values and atomically replaces changed IndexedDB records', async () => {
    const keep = { id: 'keep', name: 'Keep', updatedAt: 1 }
    const remove = { id: 'remove', name: 'Remove', updatedAt: 2 }
    const snapshot: PersistenceLogicalSnapshot = {
      analyticsViews: [
        { id: keep.id, updatedAt: keep.updatedAt, value: keep },
        { id: remove.id, updatedAt: remove.updatedAt, value: remove },
      ],
      conversations: [],
      messages: [],
      revision: 7,
      savedTabs: {
        categories: [],
        collections: [],
        groups: [],
        memberships: [],
        urls: [],
      },
    }
    const readConsistentSnapshot = vi.fn(async () => snapshot)
    const commit = vi.fn(async () => ({
      changedScopes: ['analyticsViews'] as const,
      revision: 8,
    }))
    const dataPlane = createIndexedDbAnalyticsViewsDataPlane({
      reader: { readConsistentSnapshot },
      unitOfWork: { commit },
    })

    await expect(dataPlane.readValues()).resolves.toEqual([keep, remove])
    const add = { id: 'add', name: 'Add', updatedAt: 3 }
    await dataPlane.changeValues({ put: [keep, add], delete: ['remove'] })

    expect(commit).toHaveBeenCalledWith(
      {
        analyticsViews: {
          delete: ['remove'],
          put: [{ id: 'add', updatedAt: 3, value: add }],
        },
      },
      { expectedRevision: 7 },
    )
  })

  it('preserves concurrent additions and deletes only named view IDs', async () => {
    const first = { id: 'first', updatedAt: 1 }
    const other = { id: 'other', updatedAt: 2 }
    const local = { id: 'local', updatedAt: 3 }
    const views = [first]
    const commit = vi.fn()
    const dataPlane = createIndexedDbAnalyticsViewsDataPlane({
      reader: {
        readConsistentSnapshot: async () => ({
          analyticsViews: views.map((value) => ({ ...value, value })),
          revision: views.length,
        }),
      },
      unitOfWork: { commit },
    })
    await expect(dataPlane.readValues()).resolves.toEqual([first])
    views.push(other)
    await dataPlane.changeValues({ put: [local] })
    expect(commit).toHaveBeenCalledExactlyOnceWith(
      { analyticsViews: { put: [{ ...local, value: local }] } },
      { expectedRevision: 2 },
    )
    await dataPlane.changeValues({ delete: ['first', 'missing', 'first'] })
    expect(commit).toHaveBeenLastCalledWith(
      { analyticsViews: { delete: ['first'] } },
      { expectedRevision: 2 },
    )
    await expect(
      dataPlane.changeValues({ put: [first], delete: ['first'] }),
    ).rejects.toThrow('IDs must be unique')
    expect(commit).toHaveBeenCalledTimes(2)
    const failure = new Error('revision conflict')
    commit.mockRejectedValueOnce(failure)
    await expect(dataPlane.changeValues({ put: [local] })).rejects.toBe(failure)
    expect(commit).toHaveBeenCalledTimes(3)
  })

  it('skips an unchanged IndexedDB replacement', async () => {
    const value = { id: 'view-1', name: 'View', updatedAt: 1 }
    const readConsistentSnapshot = vi.fn(async () => ({
      analyticsViews: [{ id: value.id, updatedAt: value.updatedAt, value }],
      conversations: [],
      messages: [],
      revision: 1,
      savedTabs: {
        categories: [],
        collections: [],
        groups: [],
        memberships: [],
        urls: [],
      },
    }))
    const commit = vi.fn()
    const dataPlane = createIndexedDbAnalyticsViewsDataPlane({
      reader: { readConsistentSnapshot },
      unitOfWork: { commit },
    })

    await dataPlane.changeValues({ put: [value] })

    expect(commit).not.toHaveBeenCalled()
  })

  it('rejects invalid or duplicate IndexedDB values before commit', async () => {
    const readConsistentSnapshot = vi.fn(async () => ({
      analyticsViews: [],
      conversations: [],
      messages: [],
      revision: 1,
      savedTabs: {
        categories: [],
        collections: [],
        groups: [],
        memberships: [],
        urls: [],
      },
    }))
    const commit = vi.fn()
    const dataPlane = createIndexedDbAnalyticsViewsDataPlane({
      reader: { readConsistentSnapshot },
      unitOfWork: { commit },
    })

    await expect(
      dataPlane.changeValues({ put: [{ id: 'invalid' }] }),
    ).rejects.toThrow('not a valid persistence record')
    await expect(
      dataPlane.changeValues({
        put: [
          { id: 'duplicate', updatedAt: 1 },
          { id: 'duplicate', updatedAt: 2 },
        ],
      }),
    ).rejects.toThrow('IDs must be unique')
    expect(commit).not.toHaveBeenCalled()
  })
})
