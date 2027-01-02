import { describe, expect, it, vi } from 'vitest'

import type { CustomProjectsCommandService } from '@/contexts/saved-tabs/application/ports/CustomProjectsCommandService'
import { createSavedTabsCustomProjectDto } from '@/contexts/saved-tabs/application/testing/SavedTabsPresentationFixtures'

import { createRenameCustomProjectCategoryUseCase } from './RenameCustomProjectCategoryUseCase'

const buildCommandService = (): {
  commandService: CustomProjectsCommandService
  renameCategoryInProject: ReturnType<typeof vi.fn>
} => {
  const renameCategoryInProject = vi.fn(async () => undefined)
  const commandService = {
    addCategoryToProject: vi.fn(),
    addUrlToCustomProject: vi.fn(),
    moveUrlBetweenCustomProjects: vi.fn(),
    removeCategoryFromProject: vi.fn(),
    removeUrlFromCustomProject: vi.fn(),
    removeUrlIdsFromAllCustomProjects: vi.fn(),
    removeUrlsFromAllCustomProjects: vi.fn(),
    removeUrlsFromCustomProject: vi.fn(),
    renameCategoryInProject,
    reorderProjectUrls: vi.fn(),
    setUrlCategory: vi.fn(),
    updateCategoryOrder: vi.fn(),
    updateProjectKeywords: vi.fn(),
  }
  return {
    commandService: commandService as unknown as CustomProjectsCommandService,
    renameCategoryInProject,
  }
}

const createUseCase = () => {
  const { commandService, renameCategoryInProject } = buildCommandService()
  const project = createSavedTabsCustomProjectDto({
    categories: ['Inbox', 'Done'],
    id: 'project-1',
    name: 'Project',
  })
  return {
    rename: createRenameCustomProjectCategoryUseCase({
      customProjectRepository: {
        findById: async (id) => (id === project.id ? project : null),
      },
      customProjectsCommandService: commandService,
    }),
    renameCategoryInProject,
  }
}

describe('RenameCustomProjectCategoryUseCase', () => {
  it('port の renameCategoryInProject を projectId / old / new で呼び出す', async () => {
    const { rename, renameCategoryInProject } = createUseCase()

    await rename({
      newCategoryName: 'Later',
      oldCategoryName: 'Inbox',
      projectId: 'project-1',
    })

    expect(renameCategoryInProject).toHaveBeenCalledWith(
      'project-1',
      'Inbox',
      'Later',
    )
  })

  it.each([
    ['a'.repeat(201), 'tooLong'],
    ['Done', 'duplicate'],
    [' Done ', 'duplicate'],
  ])('使えない名前 %j は port を呼ばずに理由を返す', async (name, reason) => {
    const { rename, renameCategoryInProject } = createUseCase()

    expect(
      await rename({
        newCategoryName: name,
        oldCategoryName: 'Inbox',
        projectId: 'project-1',
      }),
    ).toBe(reason)

    expect(renameCategoryInProject).not.toHaveBeenCalled()
  })

  it('大文字と小文字だけを変えられる', async () => {
    const { rename, renameCategoryInProject } = createUseCase()

    expect(
      await rename({
        newCategoryName: 'INBOX',
        oldCategoryName: 'Inbox',
        projectId: 'project-1',
      }),
    ).toBeUndefined()

    expect(renameCategoryInProject).toHaveBeenCalledOnce()
  })

  // Enter での確定直後に入力欄を離れると、同じ変更が2回届く。
  it.each([
    ['変更元のカテゴリ', 'Renamed', 'project-1'],
    ['プロジェクト', 'Inbox', 'missing'],
  ])(
    '%sがなければ、重複とみなさず何もしない',
    async (_label, oldCategoryName, projectId) => {
      const { rename, renameCategoryInProject } = createUseCase()

      expect(
        await rename({ newCategoryName: 'Done', oldCategoryName, projectId }),
      ).toBeUndefined()

      expect(renameCategoryInProject).not.toHaveBeenCalled()
    },
  )
})
