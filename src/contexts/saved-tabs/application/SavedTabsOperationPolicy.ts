import type {
  SavedTabsQueryCapability,
  SavedTabsUseCases,
} from './SavedTabsUseCases'

type OperationPolicy =
  | 'query'
  | 'atomic-command'
  | 'external-effect'
  | 'undoable-command'
  | 'optional-search'

/** 全 operation の分類をコンパイラで網羅する。 */
export const savedTabsOperationPolicy = {
  semanticSearch: 'optional-search',
  setSavedUrlFavorite: 'atomic-command',
  openSavedUrl: 'external-effect',
  openAllSavedUrls: 'external-effect',
  deleteSite: 'atomic-command',
  deleteSites: 'atomic-command',
  deleteTabGroup: 'atomic-command',
  deleteTabGroups: 'atomic-command',
  prepareTabGroupDeletion: 'atomic-command',
  prepareTabGroupsDeletion: 'atomic-command',
  deleteSavedUrl: 'atomic-command',
  deleteSavedUrls: 'atomic-command',
  deleteSelectedSavedUrls: 'atomic-command',
  restoreOpenedUrlsSnapshot: 'atomic-command',
  restoreOpenedUrlsSnapshotView: 'atomic-command',
  syncCategoryAssignments: 'atomic-command',
  removeUnreferencedUrlRecords: 'atomic-command',
  removeUrlsFromCustomProjects: 'atomic-command',
  buildSavedTabsSnapshot: 'query',
  reorderTabGroups: 'atomic-command',
  reorderParentCategories: 'atomic-command',
  removeSubCategoryFromTabGroups: 'atomic-command',
  reorderTabGroupUrls: 'atomic-command',
  loadTabGroupsWithUrls: 'query',
  loadTabGroupUrls: 'query',
  findUrlRecordByUrl: 'query',
  setCategoryKeywords: 'atomic-command',
  addCategoryKeyword: 'atomic-command',
  renameParentCategory: 'atomic-command',
  addDomainToParentCategory: 'atomic-command',
  removeDomainFromParentCategory: 'atomic-command',
  moveDomainBetweenCategories: 'atomic-command',
  reorderDomainsInCategory: 'atomic-command',
  removeDomainsFromParentCategories: 'atomic-command',
  createParentCategory: 'atomic-command',
  deleteParentCategory: 'atomic-command',
  assignDomainToCategory: 'atomic-command',
  createCustomProject: 'atomic-command',
  deleteCustomProject: 'undoable-command',
  updateCustomProjectName: 'atomic-command',
  addUrlToCustomProject: 'atomic-command',
  removeUrlFromCustomProject: 'atomic-command',
  removeUrlsFromCustomProject: 'atomic-command',
  setCustomProjectUrlCategory: 'atomic-command',
  updateCustomProjectCategoryOrder: 'atomic-command',
  reorderCustomProjectUrls: 'atomic-command',
  renameCustomProjectCategory: 'atomic-command',
  updateCustomProjectKeywords: 'atomic-command',
  addCategoryToCustomProject: 'atomic-command',
  removeCategoryFromCustomProject: 'atomic-command',
  moveUrlBetweenCustomProjects: 'undoable-command',
  getCustomProjects: 'query',
  getCustomProjectOrder: 'query',
  getCustomProjectUndoSnapshot: 'query',
  getCustomProjectRaws: 'query',
  saveCustomProjectOrder: 'atomic-command',
  saveCustomProjects: 'atomic-command',
  restoreCustomProjectsSnapshot: 'atomic-command',
  getProjectSearchUrls: 'query',
  getProjectUrls: 'query',
  getSavedTabsPageData: 'query',
  getSavedTabs: 'query',
  repairTabGroupParentCategoryIds: 'atomic-command',
} as const satisfies Record<keyof SavedTabsUseCases, OperationPolicy>

export const isSavedTabsQuery = (
  name: string,
): name is keyof SavedTabsQueryCapability =>
  Object.entries(savedTabsOperationPolicy).some(
    ([key, policy]) => key === name && policy === 'query',
  )
