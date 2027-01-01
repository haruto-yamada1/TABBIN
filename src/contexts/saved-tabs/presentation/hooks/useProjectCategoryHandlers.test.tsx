import { act, renderHook } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import type { SavedTabsCustomProjectDto as CustomProject } from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'

import { useProjectCategoryHandlers } from './useProjectCategoryHandlers'

describe('useProjectCategoryHandlers', () => {
  it('propagates storage failures without changing the project order', async () => {
    const failure = new Error('storage unavailable')
    const save = vi.fn().mockRejectedValue(failure)
    const setCustomProjects = vi.fn()
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const refs = {
      reorderCustomProjectUrlsUseCaseRef: { current: save },
      updateCustomProjectCategoryOrderUseCaseRef: { current: save },
      setCustomProjectUrlCategoryUseCaseRef: { current: save },
    } as never
    const { result } = renderHook(() =>
      useProjectCategoryHandlers({ refs, setCustomProjects, t: (key) => key }),
    )
    await expect(
      result.current.handleReorderUrls('project-1', []),
    ).rejects.toThrow(failure)
    await expect(
      result.current.handleUpdateCategoryOrder('project-1', ['First']),
    ).rejects.toThrow(failure)
    await expect(
      result.current.handleSetUrlCategory(
        'project-1',
        'https://example.com',
        'First',
      ),
    ).rejects.toThrow(failure)
    expect(setCustomProjects).not.toHaveBeenCalled()
    logError.mockRestore()
  })

  it('URL並べ替え後は、渡されなかった URL を元の位置に残して state を更新する (#1316)', async () => {
    const initialProject: CustomProject = {
      categories: [],
      createdAt: 1,
      id: 'project-1',
      memberships: [
        { urlId: 'url-orphan' },
        { urlId: 'url-a' },
        { urlId: 'url-b' },
      ],
      name: 'Project',
      updatedAt: 2,
    }
    const reorderCustomProjectUrls = vi.fn().mockResolvedValue(undefined)
    const refs = {
      reorderCustomProjectUrlsUseCaseRef: {
        current: reorderCustomProjectUrls,
      },
    } as never
    const { result } = renderHook(() => {
      const [projects, setProjects] = useState<CustomProject[]>([
        initialProject,
      ])
      const handlers = useProjectCategoryHandlers({
        refs,
        setCustomProjects: setProjects,
        t: (key) => key,
      })
      return { ...handlers, projects }
    })

    await act(async () => {
      await result.current.handleReorderUrls('project-1', [
        {
          id: 'url-b',
          savedAt: 2,
          title: 'B',
          url: 'https://example.com/b',
        },
        {
          id: 'url-a',
          savedAt: 1,
          title: 'A',
          url: 'https://example.com/a',
        },
      ])
    })

    expect(reorderCustomProjectUrls).toHaveBeenCalledWith({
      projectId: 'project-1',
      urls: [
        {
          id: 'url-b',
          savedAt: 2,
          title: 'B',
          url: 'https://example.com/b',
        },
        {
          id: 'url-a',
          savedAt: 1,
          title: 'A',
          url: 'https://example.com/a',
        },
      ],
    })
    expect(
      result.current.projects[0]?.memberships?.map(({ urlId }) => urlId),
    ).toStrictEqual(['url-orphan', 'url-b', 'url-a'])
    // 渡された URL は全件ではないため、プロジェクトの URL 一覧にしない。
    expect(result.current.projects[0]).not.toHaveProperty('urls')
  })

  it('時計が作成前まで戻っていても、画面の更新時刻を作成時刻より前にしない (#1310)', async () => {
    const createdAt = Date.now() + 60_000
    const succeed = { current: vi.fn().mockResolvedValue(undefined) }
    const refs = {
      addCategoryToCustomProjectUseCaseRef: succeed,
      reorderCustomProjectUrlsUseCaseRef: succeed,
      updateCustomProjectCategoryOrderUseCaseRef: succeed,
    } as never
    const { result } = renderHook(() => {
      const [projects, setProjects] = useState<CustomProject[]>([
        {
          categories: ['First'],
          createdAt,
          id: 'project-1',
          name: 'Project',
          updatedAt: createdAt,
        },
      ])
      const handlers = useProjectCategoryHandlers({
        refs,
        setCustomProjects: setProjects,
        t: (key) => key,
      })
      return { ...handlers, projects }
    })

    await act(async () =>
      result.current.handleAddCategory('project-1', 'Second'),
    )
    expect(result.current.projects[0]).toMatchObject({
      categories: ['First', 'Second'],
      updatedAt: createdAt,
    })
    await act(async () =>
      result.current.handleUpdateCategoryOrder('project-1', [
        'Second',
        'First',
      ]),
    )
    expect(result.current.projects[0]).toMatchObject({
      categoryOrder: ['Second', 'First'],
      updatedAt: createdAt,
    })
    await act(async () => result.current.handleReorderUrls('project-1', []))
    expect(result.current.projects[0]).toMatchObject({
      updatedAt: createdAt,
      urls: [],
    })
  })
})
