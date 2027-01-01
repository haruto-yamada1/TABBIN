import { useCallback } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import { toast } from 'sonner'

import { showUndoToast } from '@/components/ui/undo-toast'
import { selectCustomProjectUndoSnapshotTargets } from '@/contexts/saved-tabs/application/queries/GetCustomProjectUndoSnapshotQuery'
import type { CustomProjectUndoSnapshot } from '@/contexts/saved-tabs/application/queries/GetCustomProjectUndoSnapshotQuery'
import type { SavedTabSelectionItem } from '@/contexts/saved-tabs/presentation/components/selection/SavedTabsSelectionProvider'
import { toStorageCustomProject } from '@/contexts/saved-tabs/presentation/mappers/SavedTabsSnapshotViewMapper'
import type { ViewMode } from '@/contexts/saved-tabs/presentation/types/mode'
import type {
  SavedTabsCustomProjectDto as CustomProject,
  SavedTabsProjectKeywordSettingsDto as ProjectKeywordSettings,
} from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'

import {
  showCustomProjectDeleteUndoToast,
  toRawStorageCustomProject,
} from './projectManagementDefaults'
import type { ProjectManagementRefs } from './useProjectManagementRefs'

type ProjectCrudHandlerDeps = {
  refs: ProjectManagementRefs
  setCustomProjects: Dispatch<SetStateAction<CustomProject[]>>
  setViewMode: Dispatch<SetStateAction<ViewMode>>
  customProjectsRef: RefObject<CustomProject[]>
  creatingProjectNamesRef: RefObject<Set<string>>
  t: (key: string, fallback?: string, values?: Record<string, string>) => string
}

const useProjectCrudHandlers = ({
  refs,
  setCustomProjects,
  setViewMode,
  customProjectsRef,
  creatingProjectNamesRef,
  t,
}: ProjectCrudHandlerDeps) => {
  const syncDomainDataToCustomProjects = useCallback(async (): Promise<
    CustomProject[]
  > => {
    try {
      const raws = await refs.getCustomProjectRawsQueryRef.current()
      const projects = raws.map(toRawStorageCustomProject)
      setCustomProjects(projects)
      return projects
    } catch (error) {
      console.error('データ同期エラー:', error)
      try {
        const latestRaws = await refs.getCustomProjectRawsQueryRef.current()
        const latestProjects = latestRaws.map(toRawStorageCustomProject)
        setCustomProjects(latestProjects)
        return latestProjects
      } catch (error) {
        console.error('プロジェクト再取得エラー:', error)
        return []
      }
    }
  }, [setCustomProjects, refs.getCustomProjectRawsQueryRef])

  const handleViewModeChange = useCallback(
    async (mode: ViewMode): Promise<void> => {
      console.log(`ビューモードを ${mode} に変更します`)
      setViewMode(mode)
      if (mode !== 'custom') {
        return
      }
      console.log('カスタムモードに切り替え: データ同期を開始')
      await syncDomainDataToCustomProjects()
    },
    [setViewMode, syncDomainDataToCustomProjects],
  )

  const handleCreateProject = useCallback(
    async (name: string): Promise<void> => {
      const normalizedName = name.trim()
      const projectKey = normalizedName.toLowerCase()
      if (!normalizedName) {
        return
      }
      if (creatingProjectNamesRef.current.has(projectKey)) {
        return
      }

      creatingProjectNamesRef.current.add(projectKey)
      try {
        const { project: newProject } =
          await refs.createCustomProjectUseCaseRef.current({
            name: normalizedName,
          })
        const storageProject = toStorageCustomProject(newProject)
        setCustomProjects((prev) => {
          const withoutCreated = prev.filter(
            (project) => project.id !== newProject.id,
          )
          return [storageProject, ...withoutCreated]
        })
        toast.success(
          t('savedTabs.projectAdded', undefined, {
            name: normalizedName,
          }),
        )
      } catch (error) {
        console.error('プロジェクト作成エラー:', error)
        if (
          error instanceof Error &&
          error.message.startsWith('DUPLICATE_PROJECT_NAME:')
        ) {
          toast.error(
            t('savedTabs.projects.duplicateName', undefined, {
              name: normalizedName,
            }),
          )
        } else {
          toast.error(t('savedTabs.projects.createError'))
        }
      } finally {
        creatingProjectNamesRef.current.delete(projectKey)
      }
    },
    [
      creatingProjectNamesRef,
      refs.createCustomProjectUseCaseRef,
      setCustomProjects,
      t,
    ],
  )

  const reloadProjects = useCallback(async (): Promise<void> => {
    const updatedRaws = await refs.getCustomProjectRawsQueryRef.current()
    setCustomProjects(updatedRaws.map(toRawStorageCustomProject))
  }, [refs.getCustomProjectRawsQueryRef, setCustomProjects])

  const handleDeleteProject = useCallback(
    async (projectId: string): Promise<void> => {
      try {
        const project = customProjectsRef.current.find(
          (p) => p.id === projectId,
        )
        if (!project) {
          return
        }
        const { undo } = await refs.deleteCustomProjectUseCaseRef.current({
          projectId,
        })
        setCustomProjects((prev) => prev.filter((p) => p.id !== projectId))
        const message = t('savedTabs.projects.deleted', undefined, {
          name: project.name,
        })
        if (undo) {
          showUndoToast({ message, onUndone: reloadProjects, t, undo })
        } else {
          toast.success(message)
        }
        // 未分類へ移った URL を、画面を読み込み直さなくても表示する。
        try {
          await reloadProjects()
        } catch (error) {
          console.error('プロジェクト削除後の再読み込みエラー:', error)
          toast.error(t('savedTabs.projects.refreshError'))
        }
      } catch (error) {
        console.error('プロジェクト削除エラー:', error)
        toast.error(t('savedTabs.projects.deleteError'))
      }
    },
    [
      customProjectsRef,
      refs.deleteCustomProjectUseCaseRef,
      reloadProjects,
      setCustomProjects,
      t,
    ],
  )

  const handleRenameProject = useCallback(
    async (projectId: string, newName: string): Promise<void> => {
      try {
        await refs.updateCustomProjectNameUseCaseRef.current({
          newName,
          projectId,
        })
        setCustomProjects((prev) =>
          prev.map((p) =>
            p.id === projectId
              ? {
                  ...p,
                  name: newName,
                  updatedAt: Math.max(Date.now(), p.updatedAt),
                }
              : p,
          ),
        )
        toast.success(t('savedTabs.projectManagement.renamed'))
      } catch (error) {
        console.error('プロジェクト名変更エラー:', error)
        if (
          error instanceof Error &&
          error.message.startsWith('DUPLICATE_PROJECT_NAME:')
        ) {
          toast.error(
            t('savedTabs.projects.duplicateName', undefined, {
              name: newName,
            }),
          )
        } else {
          toast.error(t('savedTabs.projectManagement.renameError'))
        }
      }
    },
    [refs.updateCustomProjectNameUseCaseRef, setCustomProjects, t],
  )

  const handleUpdateProjectKeywords = useCallback(
    async (
      projectId: string,
      projectKeywords: ProjectKeywordSettings,
    ): Promise<void> => {
      try {
        await refs.updateCustomProjectKeywordsUseCaseRef.current({
          projectId,
          projectKeywords,
        })
        setCustomProjects((prev) =>
          prev.map((project) =>
            project.id === projectId
              ? {
                  ...project,
                  projectKeywords,
                  updatedAt: Math.max(Date.now(), project.updatedAt),
                }
              : project,
          ),
        )
        toast.success(t('savedTabs.projects.keywordsUpdated'))
      } catch (error) {
        console.error('キーワード設定更新エラー:', error)
        toast.error(t('savedTabs.projects.keywordsUpdateError'))
      }
    },
    [refs.updateCustomProjectKeywordsUseCaseRef, setCustomProjects, t],
  )

  const handleAddUrlToProject = useCallback(
    async (projectId: string, url: string, title: string): Promise<void> => {
      try {
        await refs.addUrlToCustomProjectUseCaseRef.current({
          projectId,
          title,
          url,
        })
        const updatedRaws = await refs.getCustomProjectRawsQueryRef.current()
        setCustomProjects(updatedRaws.map(toRawStorageCustomProject))
        toast.success(t('savedTabs.tab.added'))
      } catch (error) {
        console.error('URL追加エラー:', error)
        toast.error(t('savedTabs.tab.addError'))
      }
    },
    [
      refs.addUrlToCustomProjectUseCaseRef,
      refs.getCustomProjectRawsQueryRef,
      setCustomProjects,
      t,
    ],
  )

  const refreshProjectsAfterDeletion = useCallback(async (): Promise<void> => {
    try {
      await reloadProjects()
    } catch (error) {
      console.error('URL削除後の再読み込みエラー:', error)
      toast.error(t('savedTabs.selection.refreshFailed'))
    }
  }, [reloadProjects, t])

  const handleDeleteUrlFromProject = useCallback(
    async (projectId: string, url: string): Promise<void> => {
      try {
        const undoSnapshot =
          await refs.getCustomProjectUndoSnapshotQueryRef.current({
            includeSavedUrls: true,
            targets: [{ projectId, urls: [url] }],
          })
        await refs.removeUrlFromCustomProjectUseCaseRef.current({
          projectId,
          url,
        })
        showCustomProjectDeleteUndoToast({
          getCustomProjectRawsQuery: refs.getCustomProjectRawsQueryRef.current,
          count: 1,
          restoreCustomProjectsSnapshotUseCase:
            refs.restoreCustomProjectsSnapshotUseCaseRef.current,
          setCustomProjects,
          snapshot: undoSnapshot,
          t,
        })
        await refreshProjectsAfterDeletion()
      } catch (error) {
        console.error('URL削除エラー:', error)
        toast.error(t('savedTabs.tab.deleteError'))
      }
    },
    [
      refreshProjectsAfterDeletion,
      refs.getCustomProjectUndoSnapshotQueryRef,
      refs.removeUrlFromCustomProjectUseCaseRef,
      refs.getCustomProjectRawsQueryRef,
      refs.restoreCustomProjectsSnapshotUseCaseRef,
      setCustomProjects,
      t,
    ],
  )

  const handleDeleteUrlsFromProject = useCallback(
    async (projectId: string, urls: string[]): Promise<void> => {
      try {
        const undoSnapshot =
          await refs.getCustomProjectUndoSnapshotQueryRef.current({
            includeSavedUrls: true,
            targets: [{ projectId, urls }],
          })
        await refs.removeUrlsFromCustomProjectUseCaseRef.current({
          projectId,
          urls,
        })
        showCustomProjectDeleteUndoToast({
          getCustomProjectRawsQuery: refs.getCustomProjectRawsQueryRef.current,
          count: urls.length,
          restoreCustomProjectsSnapshotUseCase:
            refs.restoreCustomProjectsSnapshotUseCaseRef.current,
          setCustomProjects,
          snapshot: undoSnapshot,
          t,
        })
        await refreshProjectsAfterDeletion()
      } catch (error) {
        console.error('URL一括削除エラー:', error)
        toast.error(t('savedTabs.tab.deleteError'))
      }
    },
    [
      refreshProjectsAfterDeletion,
      refs.getCustomProjectUndoSnapshotQueryRef,
      refs.removeUrlsFromCustomProjectUseCaseRef,
      refs.getCustomProjectRawsQueryRef,
      refs.restoreCustomProjectsSnapshotUseCaseRef,
      setCustomProjects,
      t,
    ],
  )

  const handleDeleteSelectedUrls = useCallback(
    async (items: SavedTabSelectionItem[]): Promise<void> => {
      if (items.length === 0) {
        return
      }
      const byProject = new Map<string, string[]>()
      for (const item of items) {
        const urls = byProject.get(item.groupId) ?? []
        urls.push(item.url)
        byProject.set(item.groupId, urls)
      }
      let undoSnapshot: CustomProjectUndoSnapshot | undefined
      let deletedCount = 0
      const completedTargets: { projectId: string; urls: string[] }[] = []
      try {
        undoSnapshot = await refs.getCustomProjectUndoSnapshotQueryRef.current({
          includeSavedUrls: true,
          targets: [...byProject].map(([projectId, urls]) => ({
            projectId,
            urls,
          })),
        })
        for (const [projectId, urls] of byProject) {
          // 同一 session の revision を順に更新するため直列に実行する。
          // eslint-disable-next-line eslint/no-await-in-loop
          await refs.removeUrlsFromCustomProjectUseCaseRef.current({
            projectId,
            urls,
          })
          completedTargets.push({ projectId, urls })
          deletedCount += urls.length
        }
      } catch (error) {
        // プロジェクトをまたぐ削除は 1 回ずつ commit される。先行分が
        // 確定した対象だけを snapshot から選び、未削除の後続プロジェクトを
        // Undo で巻き戻さないようにしてから、選択ストアへ失敗を伝える。
        console.error('選択URL削除エラー:', error)
        if (undoSnapshot && deletedCount > 0) {
          showCustomProjectDeleteUndoToast({
            getCustomProjectRawsQuery:
              refs.getCustomProjectRawsQueryRef.current,
            count: deletedCount,
            restoreCustomProjectsSnapshotUseCase:
              refs.restoreCustomProjectsSnapshotUseCaseRef.current,
            setCustomProjects,
            snapshot: selectCustomProjectUndoSnapshotTargets(
              undoSnapshot,
              completedTargets,
            ),
            t,
          })
          await refreshProjectsAfterDeletion()
        }
        throw error
      }
      // 削除は確定済みなので、一覧の再読み込みに失敗しても Undo は残す。
      showCustomProjectDeleteUndoToast({
        getCustomProjectRawsQuery: refs.getCustomProjectRawsQueryRef.current,
        count: items.length,
        restoreCustomProjectsSnapshotUseCase:
          refs.restoreCustomProjectsSnapshotUseCaseRef.current,
        setCustomProjects,
        snapshot: undoSnapshot,
        t,
      })
      await refreshProjectsAfterDeletion()
    },
    [
      refreshProjectsAfterDeletion,
      refs.getCustomProjectUndoSnapshotQueryRef,
      refs.removeUrlsFromCustomProjectUseCaseRef,
      refs.getCustomProjectRawsQueryRef,
      refs.restoreCustomProjectsSnapshotUseCaseRef,
      setCustomProjects,
      t,
    ],
  )

  return {
    handleAddUrlToProject,
    handleCreateProject,
    handleDeleteProject,
    handleDeleteUrlFromProject,
    handleDeleteUrlsFromProject,
    handleDeleteSelectedUrls,
    handleRenameProject,
    handleUpdateProjectKeywords,
    handleViewModeChange,
    syncDomainDataToCustomProjects,
  }
}

export { useProjectCrudHandlers }
