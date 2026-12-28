/**
 * @file useTabData.ts
 * @description タブグループのデータ管理（ロード・URL解決・ストレージ同期）を担う
 * カスタムフック。初回ロード、URL取得の非同期処理を内包する。
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'

import type { GetSavedTabsPageDataQuery } from '@/contexts/saved-tabs/application/queries/GetSavedTabsPageDataQuery'
import type { GetSavedTabsQuery } from '@/contexts/saved-tabs/application/queries/GetSavedTabsQuery'
import type { LoadTabGroupsWithUrlsUseCase } from '@/contexts/saved-tabs/application/use-cases/LoadTabGroupsWithUrlsUseCase'
import type {
  RepairTabGroupParentCategoryIdsCommand,
  RepairTabGroupParentCategoryIdsUseCase,
} from '@/contexts/saved-tabs/application/use-cases/RepairTabGroupParentCategoryIdsUseCase'
import { toTabGroupFromViewModel } from '@/contexts/saved-tabs/presentation/mappers/SavedTabsCompatibilityViewModelMapper'
import { toPresentationTabGroups } from '@/contexts/saved-tabs/presentation/mappers/SavedTabsSnapshotViewMapper'
import type {
  SavedTabsParentCategoryDto as ParentCategory,
  SavedTabsTabGroupDto as TabGroup,
  SavedTabsUserSettingsDto as UserSettingsDto,
} from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import { redactUrlForLog } from '@/lib/logging/redact-url'
/** UseTabData フックの引数 */
type UseTabDataParams = {
  /** URL 解決用 use-case。presentation 層が `loadTabGroupsWithUrls` 相当の操作で `@/lib/storage/tabs` を直接呼ばないようにするための依存注入ポイント。 */
  readonly loadTabGroupsWithUrlsUseCase: LoadTabGroupsWithUrlsUseCase
  /**
   * 保存タブページ全体の読み取り専用スナップショット query。
   * `tabGroupRepository` / `parentCategoryRepository` /
   * `userSettingsRepository` の直叩きを統合し、presentation 層からは
   * 1 つの関数で受け取る形に集約する（issue #510）。
   */
  readonly getSavedTabsPageDataQuery: GetSavedTabsPageDataQuery
  /**
   * 保存タブ一覧の軽量 query。`tabGroupRepository.findAll` の
   * application 側ラッパ (issue #517)。`refreshTabGroupsWithUrls` の
   * 引数なし経路で利用する。
   */
  readonly getSavedTabsQuery: GetSavedTabsQuery
  /**
   * `parentCategoryId` 未設定の `TabGroup` を `ParentCategory` 側の
   * `domains` / `domainNames` から修復する use-case (issue #517)。
   * 初回ロード時の修復保存を担う。
   */
  readonly repairTabGroupParentCategoryIdsUseCase: RepairTabGroupParentCategoryIdsUseCase
  /** 初回ロード時にカテゴリが確定したときに呼び出されるコールバック */
  readonly onCategoriesLoaded: (categories: ParentCategory[]) => void
  /** 初回ロード時にユーザー設定が確定したときに呼び出されるコールバック */
  readonly onSettingsLoaded: (settings: UserSettingsDto) => void
}

/** UseTabData フックの戻り値型 */
type UseTabDataReturn = {
  /** 保存済みタブグループ一覧（URLデータなし・rawデータ） */
  tabGroups: TabGroup[]
  /** TabGroups を直接更新するセッター */
  setTabGroups: Dispatch<SetStateAction<TabGroup[]>>
  /** 初回ロード完了まで true */
  isLoading: boolean
  /** URLデータを解決済みのタブグループ一覧 */
  tabGroupsWithUrls: TabGroup[]
  /**
   * タブグループ配列に対して URL ストレージからデータを取得し、
   * tabGroupsWithUrls を更新する。
   * @param groups - URL を解決するタブグループ配列
   */
  loadTabGroupsWithUrls: (groups: TabGroup[]) => Promise<TabGroup[]>
  /**
   * ストレージから最新の savedTabs を取得して tabGroups と tabGroupsWithUrls を再同期する。
   * @param nextGroups - 省略した場合はストレージから取得する
   */
  refreshTabGroupsWithUrls: (nextGroups?: TabGroup[]) => Promise<TabGroup[]>
}
type TabDataState = {
  isLoading: boolean
  tabGroups: TabGroup[]
  tabGroupsWithUrls: TabGroup[]
}
const logSavedTabsSummary = (savedTabs: TabGroup[]): void => {
  console.log('タブグループ数:', savedTabs.length)
  for (const group of savedTabs) {
    console.log(`グループ ${redactUrlForLog(group.domain)}:`, {
      id: group.id,
      memberships: group.memberships?.length ?? 0,
      urls: group.urls?.length ?? 0,
    })
  }
  if (savedTabs.length === 0) {
    console.log('タブグループが空です。テストデータの有無を確認...')
  }
}
/**
 * タブグループデータの管理フック。
 * 初回ロード・URL解決・ストレージ変更連携を担う。
 *
 * `loadTabGroupsWithUrlsUseCase` を介して URL 解決を委譲する
 * （旧 `@/lib/storage/tabs.resolveTabGroupsWithUrls` 直叩きを置換、
 * issue #501）。
 *
 * 初回ロード時の `tabGroups` / `parentCategories` / `userSettings` は
 * `getSavedTabsPageDataQuery` で 1 度に取得し、presentation 層から
 * `chrome.storage.local` の直叩きと repository 個別の read を撤去する
 * （issue #510）。
 *
 * `tabGroupRepository` の直接依存は撤去済みで、`refreshTabGroupsWithUrls()`
 * の引数なし経路は `getSavedTabsQuery`、初回ロード時の
 * `parentCategoryId` 修復は `repairTabGroupParentCategoryIdsUseCase`
 * 経由に委譲する（issue #517）。
 *
 * @param params - フック引数（use-case / query / port / コールバック）
 * @returns UseTabDataReturn
 */
const useTabData = ({
  loadTabGroupsWithUrlsUseCase,
  getSavedTabsPageDataQuery,
  getSavedTabsQuery,
  repairTabGroupParentCategoryIdsUseCase,
  onCategoriesLoaded,
  onSettingsLoaded,
}: UseTabDataParams): UseTabDataReturn => {
  const [tabData, setTabData] = useState<TabDataState>({
    isLoading: true,
    tabGroups: [],
    tabGroupsWithUrls: [],
  })
  const { isLoading, tabGroups, tabGroupsWithUrls } = tabData
  const refreshGenerationRef = useRef(0)
  const setTabGroups: Dispatch<SetStateAction<TabGroup[]>> = useCallback(
    (nextGroups) => {
      refreshGenerationRef.current += 1
      setTabData((prev) => ({
        ...prev,
        tabGroups:
          typeof nextGroups === 'function'
            ? nextGroups(prev.tabGroups)
            : nextGroups,
      }))
    },
    [],
  )
  const skipNextTabGroupsSyncRef = useRef(false)

  // コールバック参照を ref で保持（useEffect 依存配列の安定性のため）
  const onCategoriesLoadedRef = useRef(onCategoriesLoaded)
  const onSettingsLoadedRef = useRef(onSettingsLoaded)
  useEffect(() => {
    onCategoriesLoadedRef.current = onCategoriesLoaded
  }, [onCategoriesLoaded])
  useEffect(() => {
    onSettingsLoadedRef.current = onSettingsLoaded
  }, [onSettingsLoaded])

  // use-case 参照を ref で保持（useCallback の依存安定性のため）
  const loadTabGroupsWithUrlsUseCaseRef = useRef(loadTabGroupsWithUrlsUseCase)
  useEffect(() => {
    loadTabGroupsWithUrlsUseCaseRef.current = loadTabGroupsWithUrlsUseCase
  }, [loadTabGroupsWithUrlsUseCase])

  // query / use-case 参照も ref で保持
  // （useEffect / useCallback の依存安定性のため）
  const getSavedTabsPageDataQueryRef = useRef(getSavedTabsPageDataQuery)
  const getSavedTabsQueryRef = useRef(getSavedTabsQuery)
  const repairTabGroupParentCategoryIdsUseCaseRef = useRef(
    repairTabGroupParentCategoryIdsUseCase,
  )
  useEffect(() => {
    getSavedTabsPageDataQueryRef.current = getSavedTabsPageDataQuery
  }, [getSavedTabsPageDataQuery])
  useEffect(() => {
    getSavedTabsQueryRef.current = getSavedTabsQuery
  }, [getSavedTabsQuery])
  useEffect(() => {
    repairTabGroupParentCategoryIdsUseCaseRef.current =
      repairTabGroupParentCategoryIdsUseCase
  }, [repairTabGroupParentCategoryIdsUseCase])

  /**
   * タブグループ配列に対して各グループの URL をストレージから取得する。
   * @param groups - 対象のタブグループ配列
   * @returns URL が解決されたタブグループ配列
   */
  const loadTabGroupsWithUrls = useCallback(
    async (groups: TabGroup[]): Promise<TabGroup[]> => {
      if (groups.length === 0) {
        return []
      }
      console.log('タブグループのURL取得を開始...')
      const { tabGroups: groupsWithUrls } =
        await loadTabGroupsWithUrlsUseCaseRef.current({
          tabGroups: groups.map(toTabGroupFromViewModel),
        })
      const presentationGroups = toPresentationTabGroups(groupsWithUrls)
      for (const group of presentationGroups) {
        if (group.urls && group.urls.length > 0) {
          console.log(
            `グループ ${redactUrlForLog(group.domain)}: ${group.urls.length}個のURLを取得`,
          )
          continue
        }
        console.log(`グループ ${redactUrlForLog(group.domain)}: URLなし`)
      }
      return presentationGroups
    },
    [],
  )

  /**
   * ストレージから最新の savedTabs を取得して tabGroups と tabGroupsWithUrls を再同期する。
   * @param nextGroups - 省略した場合はストレージから取得する
   * @returns 正規化されたタブグループ配列
   */
  const refreshTabGroupsWithUrls = useCallback(
    async (nextGroups?: TabGroup[]): Promise<TabGroup[]> => {
      const generation = ++refreshGenerationRef.current
      const normalizedGroups = nextGroups
        ? [...nextGroups]
        : toPresentationTabGroups(await getSavedTabsQueryRef.current())
      const groupsWithUrls = await loadTabGroupsWithUrls(normalizedGroups)
      // 古い非同期結果で新しい画面状態を上書きしない。
      if (generation !== refreshGenerationRef.current) {
        return normalizedGroups
      }
      skipNextTabGroupsSyncRef.current = true
      setTabData((prev) => ({
        ...prev,
        tabGroups: normalizedGroups,
        tabGroupsWithUrls: groupsWithUrls,
      }))
      return normalizedGroups
    },
    [loadTabGroupsWithUrls],
  )

  // ページ読み込み時に IndexedDB の初回データをロードする
  useEffect(() => {
    let cancelled = false
    // cleanup 後の代入は型 narrowing で追跡できないため、関数経由で判定する。
    const isCancelled = () => cancelled
    // 初回 query と修復も refresh / 楽観更新と同じ世代で照合する。
    const generation = refreshGenerationRef.current
    const superseded = () => generation !== refreshGenerationRef.current
    const loadSavedTabs = async () => {
      try {
        // データ読み込み: page data query 経由 (issue #510)
        const pageData = await getSavedTabsPageDataQueryRef.current()
        if (isCancelled()) {
          return
        }
        const savedTabs = toPresentationTabGroups(pageData.tabGroups)
        const parentCategories = [...pageData.parentCategories]
        const userSettings = pageData.userSettings
        logSavedTabsSummary(savedTabs)

        // ユーザー設定を親コンポーネントに通知
        onSettingsLoadedRef.current(userSettings)

        // カテゴリを読み込み
        console.log('読み込まれた親カテゴリ:', parentCategories)
        onCategoriesLoadedRef.current(parentCategories)

        if (superseded()) {
          setTabData((prev) => ({ ...prev, isLoading: false }))
          return
        }

        // parentCategoryId 修復は application use-case 経由 (issue #517)。
        // 修復があった場合のみ use-case 内で `tabGroupRepository.saveAll` が
        // 走り、storage への副作用は use-case 側に閉じている。
        // display DTO を rich field のまま application use-case へ渡す。
        const repairCommand: RepairTabGroupParentCategoryIdsCommand = {
          tabGroups: pageData.tabGroups,
          parentCategories,
        }
        const { tabGroups: repairedTabGroups } =
          await repairTabGroupParentCategoryIdsUseCaseRef.current(repairCommand)
        if (isCancelled()) {
          return
        }
        // application DTO → presentation 投影は mapper 内に閉じる。
        const finalTabGroups = toPresentationTabGroups(repairedTabGroups)
        setTabData((prev) => ({
          ...prev,
          isLoading: false,
          tabGroups: superseded() ? prev.tabGroups : finalTabGroups,
        }))
      } catch (error) {
        if (isCancelled()) {
          return
        }
        console.error('保存されたタブの読み込みエラー:', error)
        setTabData((prev) => ({
          ...prev,
          isLoading: false,
        }))
      }
    }
    void loadSavedTabs()
    return () => {
      cancelled = true
      refreshGenerationRef.current += 1
    }
  }, [])

  // タブグループが更新されたらURLデータを取得する
  useEffect(() => {
    let cancelled = false
    const loadUrlsForTabGroups = async () => {
      if (skipNextTabGroupsSyncRef.current) {
        skipNextTabGroupsSyncRef.current = false
        return
      }
      const groupsWithUrls = await loadTabGroupsWithUrls(tabGroups)
      if (!cancelled) {
        console.log('URL取得完了、状態を更新...')
        setTabData((prev) => ({
          ...prev,
          tabGroupsWithUrls: groupsWithUrls,
        }))
      }
    }
    void loadUrlsForTabGroups().catch((error: unknown) => {
      // URL 解決は画面表示をブロックしない背景処理。Practice の破棄などで
      // セッションが終了した場合も unhandled rejection にしない。
      if (!cancelled) {
        console.error('タブグループのURL取得エラー:', error)
      }
    })
    return () => {
      cancelled = true
    }
  }, [tabGroups, loadTabGroupsWithUrls])
  return {
    isLoading,
    loadTabGroupsWithUrls,
    refreshTabGroupsWithUrls,
    setTabGroups,
    tabGroups,
    tabGroupsWithUrls,
  }
}

export type { UseTabDataReturn }
export { useTabData }
