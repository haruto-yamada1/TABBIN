import type { SavedTabsPresentationPorts } from '@/contexts/saved-tabs/application/ports/SavedTabsPresentationPorts'
import type { SavedTabsUseCases } from '@/contexts/saved-tabs/application/SavedTabsUseCases'

/** 未 stub の operation を呼んだ時点で名前付きで fail-fast する。 */
const notStubbed = (name: string) => (): never => {
  throw new Error(`SavedTabsUseCases.${name} is not stubbed`)
}

/** 全必須 operation を明示した testing 専用 stub。Proxy は使わない。 */
const createNotStubbedUseCases = (): SavedTabsUseCases => ({
  openSavedUrl: notStubbed('openSavedUrl'),
  openAllSavedUrls: notStubbed('openAllSavedUrls'),
  moveUrlBetweenCustomProjects: notStubbed('moveUrlBetweenCustomProjects'),
  setSavedUrlFavorite: notStubbed('setSavedUrlFavorite'),
  deleteSite: notStubbed('deleteSite'),
  deleteSites: notStubbed('deleteSites'),
  deleteTabGroup: notStubbed('deleteTabGroup'),
  deleteTabGroups: notStubbed('deleteTabGroups'),
  prepareTabGroupDeletion: notStubbed('prepareTabGroupDeletion'),
  prepareTabGroupsDeletion: notStubbed('prepareTabGroupsDeletion'),
  deleteSavedUrl: notStubbed('deleteSavedUrl'),
  deleteSavedUrls: notStubbed('deleteSavedUrls'),
  deleteSelectedSavedUrls: notStubbed('deleteSelectedSavedUrls'),
  restoreOpenedUrlsSnapshot: notStubbed('restoreOpenedUrlsSnapshot'),
  restoreOpenedUrlsSnapshotView: notStubbed('restoreOpenedUrlsSnapshotView'),
  syncCategoryAssignments: notStubbed('syncCategoryAssignments'),
  removeUnreferencedUrlRecords: notStubbed('removeUnreferencedUrlRecords'),
  removeUrlsFromCustomProjects: notStubbed('removeUrlsFromCustomProjects'),
  buildSavedTabsSnapshot: notStubbed('buildSavedTabsSnapshot'),
  reorderTabGroups: notStubbed('reorderTabGroups'),
  reorderParentCategories: notStubbed('reorderParentCategories'),
  removeSubCategoryFromTabGroups: notStubbed('removeSubCategoryFromTabGroups'),
  reorderTabGroupUrls: notStubbed('reorderTabGroupUrls'),
  loadTabGroupsWithUrls: notStubbed('loadTabGroupsWithUrls'),
  loadTabGroupUrls: notStubbed('loadTabGroupUrls'),
  findUrlRecordByUrl: notStubbed('findUrlRecordByUrl'),
  setCategoryKeywords: notStubbed('setCategoryKeywords'),
  addCategoryKeyword: notStubbed('addCategoryKeyword'),
  renameParentCategory: notStubbed('renameParentCategory'),
  addDomainToParentCategory: notStubbed('addDomainToParentCategory'),
  removeDomainFromParentCategory: notStubbed('removeDomainFromParentCategory'),
  moveDomainBetweenCategories: notStubbed('moveDomainBetweenCategories'),
  reorderDomainsInCategory: notStubbed('reorderDomainsInCategory'),
  removeDomainsFromParentCategories: notStubbed(
    'removeDomainsFromParentCategories',
  ),
  createParentCategory: notStubbed('createParentCategory'),
  deleteParentCategory: notStubbed('deleteParentCategory'),
  assignDomainToCategory: notStubbed('assignDomainToCategory'),
  createCustomProject: notStubbed('createCustomProject'),
  deleteCustomProject: notStubbed('deleteCustomProject'),
  updateCustomProjectName: notStubbed('updateCustomProjectName'),
  addUrlToCustomProject: notStubbed('addUrlToCustomProject'),
  removeUrlFromCustomProject: notStubbed('removeUrlFromCustomProject'),
  removeUrlsFromCustomProject: notStubbed('removeUrlsFromCustomProject'),
  setCustomProjectUrlCategory: notStubbed('setCustomProjectUrlCategory'),
  updateCustomProjectCategoryOrder: notStubbed(
    'updateCustomProjectCategoryOrder',
  ),
  reorderCustomProjectUrls: notStubbed('reorderCustomProjectUrls'),
  renameCustomProjectCategory: notStubbed('renameCustomProjectCategory'),
  updateCustomProjectKeywords: notStubbed('updateCustomProjectKeywords'),
  addCategoryToCustomProject: notStubbed('addCategoryToCustomProject'),
  removeCategoryFromCustomProject: notStubbed(
    'removeCategoryFromCustomProject',
  ),
  getCustomProjects: notStubbed('getCustomProjects'),
  getCustomProjectOrder: notStubbed('getCustomProjectOrder'),
  getCustomProjectUndoSnapshot: notStubbed('getCustomProjectUndoSnapshot'),
  getCustomProjectRaws: notStubbed('getCustomProjectRaws'),
  saveCustomProjectOrder: notStubbed('saveCustomProjectOrder'),
  saveCustomProjects: notStubbed('saveCustomProjects'),
  restoreCustomProjectsSnapshot: notStubbed('restoreCustomProjectsSnapshot'),
  getProjectSearchUrls: notStubbed('getProjectSearchUrls'),
  getProjectUrls: notStubbed('getProjectUrls'),
  getSavedTabsPageData: notStubbed('getSavedTabsPageData'),
  getSavedTabs: notStubbed('getSavedTabs'),
  repairTabGroupParentCategoryIds: notStubbed(
    'repairTabGroupParentCategoryIds',
  ),
})

export const createSavedTabsUseCasesStub = (
  overrides: Partial<SavedTabsUseCases> = {},
): SavedTabsUseCases => ({ ...createNotStubbedUseCases(), ...overrides })

export const createSavedTabsPresentationPortsStub = (
  overrides: Partial<SavedTabsPresentationPorts> = {},
): SavedTabsPresentationPorts => ({
  browserTabPort: overrides.browserTabPort ?? {
    open: async ({ url }) => ({ url }),
  },
  categoryAssignmentPort: overrides.categoryAssignmentPort ?? {
    saveParentCategories: async () => {},
    saveTabGroups: async () => {},
  },
  messagingPort: overrides.messagingPort ?? {
    send: async () => undefined,
  },
  storageChangePort: overrides.storageChangePort ?? {
    subscribe: () => () => {},
  },
})
