/**
 * @file useProjectManagement.ts
 * @description カスタムプロジェクトの CRUD・ビューモード切替・URL管理・
 * プロジェクト内カテゴリ管理を担うカスタムフック。
 *
 * 旧 `customProjectRepository` 直接依存 (issue #538) と
 * 旧 `CustomProjectsCommandService` 直接依存 (issue #539 / #540) を
 * 撤去し、読み取り系は application query、更新・復元系は application
 * use-case 経由のみに寄せた。presentation 層は port モジュール
 * (`CustomProjectsCommandService`) も repository モジュール
 * (`CustomProjectRepository`) も import せず、deps は query 関数と
 * use-case 関数だけを受け取る。
 */

import { useEffect, useRef, useState } from 'react'

import type { ViewMode } from '@/contexts/saved-tabs/presentation/types/mode'
import type { SavedTabsCustomProjectDto as CustomProject } from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import { useI18n } from '@/features/i18n/context/I18nProvider'

import type {
  UseProjectManagementDeps,
  UseProjectManagementReturn,
} from './projectManagementDefaults'
import { toRawStorageCustomProject } from './projectManagementDefaults'
import { useProjectCategoryHandlers } from './useProjectCategoryHandlers'
import { useProjectCrudHandlers } from './useProjectCrudHandlers'
import { useProjectManagementRefs } from './useProjectManagementRefs'
/**
 * issue #539 / #540 で `useProjectManagement` から application
 * use-case へ移設した 10 操作。
 *
 * - issue #539 範囲 (8 操作): `addUrlToCustomProject` /
 *   `removeUrlFromCustomProject` / `removeUrlsFromCustomProject` /
 *   `setUrlCategory` / `updateCategoryOrder` / `reorderProjectUrls` /
 *   `renameCategoryInProject` / `updateProjectKeywords`
 * - issue #540 範囲 (2 操作): `addCategoryToProject` /
 *   `removeCategoryFromProject`
 *
 * 旧 `CustomProjectsCommandService` パラメータは issue #540 で完全
 * に撤去され、port (`CustomProjectsCommandService`) 自体を
 * presentation 層から import しない形に統一した (受け入れ条件
 * 「useProjectManagement へ渡す CustomProject 依存が use-case /
 * query 中心になっている」)。
 */

/**
 * カスタムプロジェクト管理フック。
 * ビューモード切替・CRUD・URL管理・プロジェクト内カテゴリ管理を担う。
 *
 * 旧 `customProjectRepository` 直接依存 (issue #538) は application
 * query / use-case 経由へ移行済み。issue #539 で 8 操作を
 * `CustomProjectsCommandService` 直叩きから application use-case 経由
 * へ移設し、issue #540 で残っていた `addCategoryToProject` /
 * `removeCategoryFromProject` も application use-case へ移設する
 * ことで、port (`CustomProjectsCommandService`) 自体を presentation
 * 層から完全に撤去した (受け入れ条件「useProjectManagement へ渡す
 * CustomProject 依存が use-case / query 中心になっている」)。
 *
 * @param deps - プロジェクト capability と初期表示モードの名前付き依存。
 * 必須 operation は型で必須とし、未注入時に落ちる default は置かない (#1203)。
 * @returns UseProjectManagementReturn
 */
const useProjectManagement = ({
  useCases,
  initialViewMode,
}: UseProjectManagementDeps): UseProjectManagementReturn => {
  const { t } = useI18n()
  const [customProjects, setCustomProjects] = useState<CustomProject[]>([])
  const [viewMode, setViewMode] = useState<ViewMode>(
    initialViewMode ?? 'domain',
  )
  const customProjectsRef = useRef<CustomProject[]>([])
  const viewModeRef = useRef<ViewMode>(initialViewMode ?? 'domain')
  const creatingProjectNamesRef = useRef<Set<string>>(new Set())

  const refs = useProjectManagementRefs(useCases)

  useEffect(() => {
    customProjectsRef.current = customProjects
  }, [customProjects])
  useEffect(() => {
    viewModeRef.current = viewMode
  }, [viewMode])

  const crudHandlers = useProjectCrudHandlers({
    creatingProjectNamesRef,
    customProjectsRef,
    refs,
    setCustomProjects,
    setViewMode,
    t,
  })
  const categoryHandlers = useProjectCategoryHandlers({
    refs,
    setCustomProjects,
    t,
  })

  useEffect(() => {
    let isActive = true

    const loadProjects = async () => {
      try {
        console.log(
          '初回ロード: ビューモードとカスタムプロジェクトを取得します',
        )
        const mode = initialViewMode ?? 'domain'
        setViewMode(mode)
        console.log(`ビューモード: ${mode}`)

        const [raws, order] = await Promise.all([
          refs.getCustomProjectRawsQueryRef.current(),
          refs.getCustomProjectOrderQueryRef.current(),
        ])
        const projectsAsCust = raws.map(toRawStorageCustomProject)
        const orderKeys = [...order]
        const orderKeySet = new Set(orderKeys)
        const projectsById = new Map(
          projectsAsCust.toReversed().map((project) => [project.id, project]),
        )
        const ordered =
          orderKeys.length > 0
            ? [
                ...orderKeys
                  .map((id) => projectsById.get(id))
                  .filter(
                    (project): project is CustomProject =>
                      project !== undefined,
                  ),
                ...projectsAsCust.filter(
                  (project) => !orderKeySet.has(project.id),
                ),
              ]
            : projectsAsCust
        console.log(`カスタムプロジェクト数: ${ordered.length}`)

        if (isActive) {
          setCustomProjects(ordered)
        }
        console.log('初回ロード完了')
      } catch (error) {
        console.error('ビューモードの読み込みエラー:', error)
      }
    }
    void loadProjects()
    return () => {
      isActive = false
    }
  }, [
    initialViewMode,
    refs.getCustomProjectOrderQueryRef,
    refs.getCustomProjectRawsQueryRef,
    setCustomProjects,
    setViewMode,
  ])

  return {
    customProjects,
    customProjectsRef,
    ...crudHandlers,
    ...categoryHandlers,
    setCustomProjects,
    setViewMode,
    viewMode,
    viewModeRef,
  }
}

export type { UseProjectManagementReturn } from './projectManagementDefaults'
export { useProjectManagement }
