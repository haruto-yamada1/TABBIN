import { describe, expect, it, vi } from 'vitest'

import { selectSavedTabsActions } from './SavedTabsUseCases'
import type {
  SavedTabsCategoryCapability,
  SavedTabsProjectCapability,
  SavedTabsQueryCapability,
  SavedTabsSearchCapability,
} from './SavedTabsUseCases'
import { createSavedTabsUseCasesStub } from './testing/SavedTabsPresentationStubs'

/**
 * capability 契約の型テスト (#1203)。
 * 必須 operation を欠く代入は `bun run compile` で失敗しなければならない。
 */
// @ts-expect-error 必須 operation を欠くプロジェクト capability は代入できない
const incompleteProjectCapability: SavedTabsProjectCapability = {}

// @ts-expect-error 必須 operation を欠くカテゴリ capability は代入できない
const incompleteCategoryCapability: SavedTabsCategoryCapability = {}

void incompleteProjectCapability
void incompleteCategoryCapability

/** semanticSearch 未提供でも検索 capability として成立する (optional 明示)。 */
const searchCapabilityWithoutSemanticSearch: SavedTabsSearchCapability = {
  getProjectSearchUrls: async () => new Map(),
}

describe('SavedTabs capability 契約 (#1203)', () => {
  it('optional semanticSearch 未提供の検索 capability を受け入れる', () => {
    expect(searchCapabilityWithoutSemanticSearch.semanticSearch).toBeUndefined()
  })

  it('consumer は capability 経由で必要な operation だけを呼べる', async () => {
    const getSavedTabs = vi.fn(async () => [])
    const useCases = createSavedTabsUseCasesStub({ getSavedTabs })
    const queryCapability: SavedTabsQueryCapability = useCases

    await expect(queryCapability.getSavedTabs()).resolves.toEqual([])
    expect(getSavedTabs).toHaveBeenCalledOnce()
  })

  it('用途ごとに必要な操作だけを実際に渡す', async () => {
    const getProjectSearchUrls = vi.fn(async () => new Map())
    const syncCategoryAssignments = vi.fn(async () => ({
      assignedTabGroupIds: [],
      unassignedTabGroupIds: [],
      updatedCategoryIds: [],
    }))
    const useCases = createSavedTabsUseCasesStub({
      getProjectSearchUrls,
      syncCategoryAssignments,
    })
    const actions = selectSavedTabsActions(useCases)
    expect(Object.keys(actions.opening).toSorted()).toEqual([
      'buildSavedTabsSnapshot',
      'findUrlRecordByUrl',
      'openAllSavedUrls',
      'openSavedUrl',
      'restoreOpenedUrlsSnapshotView',
    ])
    expect(actions.opening.openSavedUrl).toBe(useCases.openSavedUrl)
    expect(Object.keys(actions.projectSearch)).toEqual(['getProjectSearchUrls'])
    expect(actions.projectSearch.getProjectSearchUrls).toBe(
      getProjectSearchUrls,
    )
    expect(Object.keys(actions.categorySync)).toEqual([
      'syncCategoryAssignments',
    ])
    await actions.categorySync.syncCategoryAssignments({})
    expect(syncCategoryAssignments).toHaveBeenCalledWith({})
  })

  it('未 stub の必須 operation は名前付きで fail-fast する', () => {
    const projectCapability: SavedTabsProjectCapability =
      createSavedTabsUseCasesStub()

    expect(() => {
      void projectCapability.createCustomProject({ name: 'x' })
    }).toThrow('SavedTabsUseCases.createCustomProject is not stubbed')
  })
})
