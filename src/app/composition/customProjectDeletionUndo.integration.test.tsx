import { act, renderHook, waitFor } from '@testing-library/react'
import { IDBFactory } from 'fake-indexeddb'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PersistenceOperationGatePort } from '@/contexts/saved-tabs/application/ports/PersistenceBootstrapPort'
import {
  createIndexedDbSavedTabsUseCases,
  createNativeIndexedDbSavedTabsRuntime,
} from '@/contexts/saved-tabs/infrastructure/composition/createIndexedDbSavedTabsUseCases'
import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { IndexedDbPersistenceUnitOfWork } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork'
import { useProjectCrudHandlers } from '@/contexts/saved-tabs/presentation/hooks/useProjectCrudHandlers'
import { toRawStorageCustomProject } from '@/contexts/saved-tabs/presentation/services/savedTabsUndoNotificationService'

import { createBackgroundSavedTabsIndexedDbDataPlane } from './backgroundSavedTabsIndexedDbDataPlane'

vi.mock('sonner', () => ({
  toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() },
}))

const clickUndo = async () => {
  const action = vi.mocked(toast.info).mock.calls.at(-1)?.[1]?.action
  if (!action || typeof action !== 'object' || !('onClick' in action)) {
    throw new Error('Undo action missing')
  }
  await act(async () => {
    await Reflect.apply(action.onClick, undefined, [undefined])
  })
}

const createFixture = async (shared = false) => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('chrome', {
    storage: {
      local: { get: vi.fn(async () => ({})), set: vi.fn(), remove: vi.fn() },
    },
  })
  const indexedDb = new IDBFactory()
  const databaseName = 'project-crud-review'
  const manager = new IndexedDbConnectionManager({ databaseName, indexedDb })
  let writes = 0
  let rejectWrite = -1
  const failure = new Error('second project commit failed')
  const gate: PersistenceOperationGatePort = {
    runIndexedDbRead: async (operation) => operation(),
    runIndexedDbWrite: async (operation) => {
      writes += 1
      if (writes === rejectWrite) {
        throw failure
      }
      return operation()
    },
  }
  const urls = ['a', 'b'].map((id) => ({
    firstSavedAt: 1,
    firstSavedAtProvenance: 'exact' as const,
    id,
    lastSavedAt: 2,
    lastSavedAtProvenance: 'exact' as const,
    normalizedUrl: `https://example.com/${id}`,
    title: id,
    updatedAt: 2,
    url: `https://example.com/${id}`,
  }))
  await new IndexedDbPersistenceUnitOfWork(manager, gate).commit({
    collections: {
      put: [
        {
          createdAt: 1,
          definition: { type: 'domain', domain: 'example.com' },
          id: 'domain',
          name: 'example.com',
          sortOrder: 0,
          updatedAt: 1,
        },
        ...['first', 'second'].map((id, sortOrder) => ({
          createdAt: 1,
          definition: {
            type: 'custom' as const,
            projectKeywords: {
              domainKeywords: [],
              titleKeywords: [],
              urlKeywords: [],
            },
          },
          id,
          name: id,
          sortOrder,
          updatedAt: 1,
        })),
      ],
    },
    memberships: {
      put: [
        ...urls.flatMap(({ id }, sortOrder) =>
          ['domain', id === 'a' ? 'first' : 'second'].map((collectionId) => ({
            addedAt: 1,
            addedAtProvenance: 'exact' as const,
            collectionId,
            sortOrder,
            updatedAt: 1,
            urlId: id,
          })),
        ),
        ...(shared
          ? [
              {
                addedAt: 1,
                addedAtProvenance: 'exact' as const,
                collectionId: 'second',
                sortOrder: 4,
                updatedAt: 1,
                urlId: 'a',
              },
            ]
          : []),
      ],
    },
    urls: { put: urls },
  })
  const useCases = createIndexedDbSavedTabsUseCases({
    connectionManager: manager,
    operationGate: gate,
  })
  const reader = new IndexedDbPersistenceSnapshotReader(manager, gate)
  const getRaws = vi.fn(useCases.getCustomProjectRaws)
  const ref = <Value,>(current: Value) => ({ current })
  const deps: Parameters<typeof useProjectCrudHandlers>[0] = {
    refs: {
      getCustomProjectOrderQueryRef: ref(useCases.getCustomProjectOrder),
      getCustomProjectUndoSnapshotQueryRef: ref(
        useCases.getCustomProjectUndoSnapshot,
      ),
      getCustomProjectRawsQueryRef: ref(getRaws),
      createCustomProjectUseCaseRef: ref(useCases.createCustomProject),
      deleteCustomProjectUseCaseRef: ref(useCases.deleteCustomProject),
      updateCustomProjectNameUseCaseRef: ref(useCases.updateCustomProjectName),
      saveCustomProjectOrderUseCaseRef: ref(useCases.saveCustomProjectOrder),
      restoreCustomProjectsSnapshotUseCaseRef: ref(
        useCases.restoreCustomProjectsSnapshot,
      ),
      addUrlToCustomProjectUseCaseRef: ref(useCases.addUrlToCustomProject),
      removeUrlFromCustomProjectUseCaseRef: ref(
        useCases.removeUrlFromCustomProject,
      ),
      removeUrlsFromCustomProjectUseCaseRef: ref(
        useCases.removeUrlsFromCustomProject,
      ),
      setCustomProjectUrlCategoryUseCaseRef: ref(
        useCases.setCustomProjectUrlCategory,
      ),
      updateCustomProjectCategoryOrderUseCaseRef: ref(
        useCases.updateCustomProjectCategoryOrder,
      ),
      reorderCustomProjectUrlsUseCaseRef: ref(
        useCases.reorderCustomProjectUrls,
      ),
      renameCustomProjectCategoryUseCaseRef: ref(
        useCases.renameCustomProjectCategory,
      ),
      updateCustomProjectKeywordsUseCaseRef: ref(
        useCases.updateCustomProjectKeywords,
      ),
      addCategoryToCustomProjectUseCaseRef: ref(
        useCases.addCategoryToCustomProject,
      ),
      removeCategoryFromCustomProjectUseCaseRef: ref(
        useCases.removeCategoryFromCustomProject,
      ),
    },
    setCustomProjects: vi.fn(),
    setViewMode: vi.fn(),
    customProjectsRef: ref([]),
    creatingProjectNamesRef: ref(new Set<string>()),
    t: (key) => key,
  }
  const hook = renderHook(() => useProjectCrudHandlers(deps))
  let nextId = 0
  const background = createBackgroundSavedTabsIndexedDbDataPlane({
    idGenerator: () => `captured-${String(++nextId)}`,
    now: () => 50,
    readExpiredUrls: async () => reader.readExpiredUrls(),
    readSnapshot: async () => reader.readVerifiedSavedTabsSnapshot(),
    session: createNativeIndexedDbSavedTabsRuntime({
      connectionManager: manager,
      operationGate: gate,
    }).session,
  })
  return {
    ...hook,
    capture: background.saveTabs,
    errors,
    useCases,
    reader,
    getRaws,
    deps,
    failure,
    failSecondDeletion: () => {
      rejectWrite = writes + 2
    },
    readAfterReopen: async () => {
      manager.close()
      const reopened = new IndexedDbConnectionManager({
        databaseName,
        indexedDb,
      })
      try {
        return await new IndexedDbPersistenceSnapshotReader(
          reopened,
          gate,
        ).readVerifiedSavedTabsSnapshot()
      } finally {
        reopened.close()
      }
    },
    close: () => {
      hook.unmount()
      manager.close()
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('custom deletion Undo at the UI and persistence boundary', () => {
  it.each(['single', 'bulk'] as const)(
    '%s retains a working Undo when list reload fails after the committed deletion',
    async (mode) => {
      const fixture = await createFixture()
      try {
        const before = await fixture.reader.readVerifiedSavedTabsSnapshot()
        fixture.getRaws.mockRejectedValueOnce(new Error('list read failed'))
        await act(async () => {
          if (mode === 'single') {
            await fixture.result.current.handleDeleteUrlFromProject(
              'first',
              'https://example.com/a',
            )
          } else {
            await fixture.result.current.handleDeleteUrlsFromProject('first', [
              'https://example.com/a',
            ])
          }
        })
        expect(
          (
            await fixture.reader.readVerifiedSavedTabsSnapshot()
          ).savedTabs.urls.map(({ id }) => id),
        ).toEqual(['b'])
        expect(toast.info).toHaveBeenCalledOnce()
        const undoCall = vi.mocked(toast.info).mock.invocationCallOrder[0]
        const reloadCall = fixture.getRaws.mock.invocationCallOrder[0]
        if (undoCall === undefined || reloadCall === undefined) {
          throw new Error('Undo registration or list read missing')
        }
        expect(undoCall).toBeLessThan(reloadCall)
        expect(toast.error).toHaveBeenCalledWith(
          'savedTabs.selection.refreshFailed',
        )
        expect(toast.error).not.toHaveBeenCalledWith(
          'savedTabs.tab.deleteError',
        )
        await clickUndo()
        const restored = await fixture.readAfterReopen()
        expect(restored.savedTabs.urls).toEqual(before.savedTabs.urls)
        expect(restored.savedTabs.memberships).toEqual(
          before.savedTabs.memberships,
        )
      } finally {
        fixture.close()
      }
    },
  )

  it.each([false, true])(
    'partial selection Undo restores only committed targets, preserving later deletions (shared=%s)',
    async (shared) => {
      const fixture = await createFixture(shared)
      try {
        fixture.failSecondDeletion()
        await act(async () => {
          await expect(
            fixture.result.current.handleDeleteSelectedUrls([
              { groupId: 'first', title: 'a', url: 'https://example.com/a' },
              { groupId: 'second', title: 'b', url: 'https://example.com/b' },
            ]),
          ).rejects.toBe(fixture.failure)
        })
        expect(
          (
            await fixture.reader.readVerifiedSavedTabsSnapshot()
          ).savedTabs.urls.map(({ id }) => id),
        ).toEqual(['b'])
        expect(toast.info).toHaveBeenCalledOnce()
        expect(fixture.errors).toHaveBeenCalledWith(
          '選択URL削除エラー:',
          fixture.failure,
        )
        await fixture.useCases.removeUrlFromCustomProject({
          projectId: 'second',
          url: 'https://example.com/b',
        })
        await clickUndo()
        const restored = await fixture.readAfterReopen()
        expect(restored.savedTabs.urls.map(({ id }) => id)).toEqual(['a'])
        expect(restored.savedTabs.memberships).toMatchObject([
          { collectionId: 'domain', urlId: 'a' },
          { collectionId: 'first', urlId: 'a' },
          ...(shared ? [{ collectionId: 'second', urlId: 'a' }] : []),
        ])
        expect(restored.savedTabs.memberships).toHaveLength(shared ? 3 : 2)
      } finally {
        fixture.close()
      }
    },
  )

  it('カテゴリのあるプロジェクトを削除しても URL は未分類に表示され、元に戻すとカテゴリも戻る (#1314)', async () => {
    const fixture = await createFixture()
    try {
      const url = 'https://example.com/a'
      await fixture.useCases.addCategoryToCustomProject({
        categoryName: 'Docs',
        projectId: 'first',
      })
      await fixture.useCases.setCustomProjectUrlCategory({
        category: 'Docs',
        projectId: 'first',
        url,
      })
      const before = await fixture.reader.readVerifiedSavedTabsSnapshot()
      fixture.deps.customProjectsRef.current = (
        await fixture.useCases.getCustomProjectRaws()
      ).map(toRawStorageCustomProject)
      const shown = () => {
        const next = vi.mocked(fixture.deps.setCustomProjects).mock
          .lastCall?.[0]
        return Array.isArray(next)
          ? next.map(({ id, memberships = [] }) => ({
              id,
              urls: memberships.map(({ category, urlId }) => [urlId, category]),
            }))
          : undefined
      }
      const second = {
        id: 'second',
        urls: [['b', undefined]],
      }

      await act(async () => fixture.result.current.handleDeleteProject('first'))

      expect(toast.error).not.toHaveBeenCalled()
      expect(shown()).toHaveLength(2)
      expect(shown()).toEqual(
        expect.arrayContaining([
          second,
          {
            id: 'custom-uncategorized',
            urls: [['a', undefined]],
          },
        ]),
      )

      await clickUndo()
      await waitFor(() => {
        expect(shown()).toEqual([
          { id: 'first', urls: [['a', 'Docs']] },
          second,
        ])
      })
      expect(toast.success).toHaveBeenCalledWith(
        'savedTabs.undo.operationUndone',
      )
      expect((await fixture.readAfterReopen()).savedTabs).toEqual(
        before.savedTabs,
      )
    } finally {
      fixture.close()
    }
  })

  it('プロジェクト削除後の再読み込みに失敗しても、削除の失敗とは通知せず、元に戻せる', async () => {
    const fixture = await createFixture()
    try {
      const before = await fixture.reader.readVerifiedSavedTabsSnapshot()
      fixture.deps.customProjectsRef.current = (
        await fixture.useCases.getCustomProjectRaws()
      ).map(toRawStorageCustomProject)
      fixture.getRaws.mockRejectedValueOnce(new Error('list read failed'))

      await act(async () => fixture.result.current.handleDeleteProject('first'))

      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        'savedTabs.projects.refreshError',
      )
      await clickUndo()
      await waitFor(() => {
        expect(toast.success).toHaveBeenCalledWith(
          'savedTabs.undo.operationUndone',
        )
      })
      expect((await fixture.readAfterReopen()).savedTabs).toEqual(
        before.savedTabs,
      )
    } finally {
      fixture.close()
    }
  })

  it('プロジェクト削除後に別のタブを保存しても、保存を残して元に戻せる (#1314)', async () => {
    const fixture = await createFixture()
    try {
      const before = await fixture.reader.readVerifiedSavedTabsSnapshot()
      fixture.deps.customProjectsRef.current = (
        await fixture.useCases.getCustomProjectRaws()
      ).map(toRawStorageCustomProject)
      await act(async () => fixture.result.current.handleDeleteProject('first'))

      // 拡張機能のアイコンなど、画面の外からの保存。a は保存し直しになる。
      await fixture.capture([
        { title: 'Later', url: 'https://later.example/page' },
        { title: 'a', url: 'https://example.com/a' },
      ])
      await clickUndo()
      await waitFor(() => {
        expect(toast.success).toHaveBeenCalledWith(
          'savedTabs.undo.operationUndone',
        )
      })

      expect(toast.error).not.toHaveBeenCalled()
      const { savedTabs } = await fixture.readAfterReopen()
      const urlById = new Map(savedTabs.urls.map(({ id, url }) => [id, url]))
      const urlsIn = (id: string) =>
        savedTabs.memberships
          .filter(({ collectionId }) => collectionId === id)
          .map(({ urlId }) => urlById.get(urlId))
      expect(urlsIn('first')).toEqual(['https://example.com/a'])
      expect(urlsIn('second')).toEqual(['https://example.com/b'])
      expect(urlsIn('custom-uncategorized')).toEqual([
        'https://later.example/page',
      ])
      expect(savedTabs.collections).toContainEqual(
        before.savedTabs.collections.find(({ id }) => id === 'first'),
      )
      // 保存し直した日時は、削除前の値へ戻さない。
      expect(savedTabs.urls.find(({ id }) => id === 'a')?.lastSavedAt).toBe(50)
      expect(
        savedTabs.memberships.find(
          ({ collectionId, urlId }) =>
            collectionId === 'first' && urlId === 'a',
        )?.addedAt,
      ).toBe(50)
    } finally {
      fixture.close()
    }
  })
})
