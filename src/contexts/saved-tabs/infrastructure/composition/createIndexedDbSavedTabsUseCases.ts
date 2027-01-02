import {
  createSavedTabsQueries,
  createSavedTabsUseCases as createApplicationSavedTabsUseCases,
} from '@/contexts/saved-tabs/application/createSavedTabsUseCases'
import { UrlOpeningPostProcessingError } from '@/contexts/saved-tabs/application/errors/UrlOpeningPostProcessingError'
import type { IndexedDbSavedTabsDataPlaneDeps } from '@/contexts/saved-tabs/application/IndexedDbSavedTabsDataPlaneDeps'
import type { PersistenceOperationGatePort } from '@/contexts/saved-tabs/application/ports/PersistenceBootstrapPort'
import type { SavedTabsUseCases } from '@/contexts/saved-tabs/application/SavedTabsUseCases'
import { mergeDeletedProject } from '@/contexts/saved-tabs/domain/services/ProjectDeletionUndoMerger'
import { createBroadcastChannelPersistenceChangeAdapter } from '@/contexts/saved-tabs/infrastructure/browser/BroadcastChannelPersistenceChangeAdapter'
import { createPersistenceChangeStorageAdapter } from '@/contexts/saved-tabs/infrastructure/browser/PersistenceChangeStorageAdapter'
import type { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { IndexedDbSavedTabsQueryAdapter } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbSavedTabsQueryAdapter'

import { createIndexedDbSavedTabsExternalDeps } from './createIndexedDbSavedTabsExternalDeps'
import type { CreateSavedTabsUseCasesDepsOptions } from './createIndexedDbSavedTabsExternalDeps'
import { createSavedTabsWriter } from './createOwnedPersistence'
import { IndexedDbSavedTabsSessionService } from './IndexedDbSavedTabsSessionService'
import type { IndexedDbSavedTabsMutableState } from './IndexedDbSavedTabsSessionService'
import {
  createNativeSavedTabsPersistenceAdapters,
  createNativeSavedTabsQueryAdapters,
} from './NativeSavedTabsPersistenceAdapters'

export type CreateIndexedDbSavedTabsUseCasesOptions = {
  readonly connectionManager: IndexedDbConnectionManager
  readonly operationGate: PersistenceOperationGatePort
  readonly presentationOptions?: CreateSavedTabsUseCasesDepsOptions
}

export type NativeIndexedDbSavedTabsRuntime = {
  readonly deps: IndexedDbSavedTabsDataPlaneDeps
  readonly session: IndexedDbSavedTabsSessionService
}

export const createNativeIndexedDbSavedTabsRuntime = ({
  connectionManager,
  operationGate: gate,
  presentationOptions = {},
}: CreateIndexedDbSavedTabsUseCasesOptions): NativeIndexedDbSavedTabsRuntime => {
  const snapshotReader = new IndexedDbPersistenceSnapshotReader(
    connectionManager,
    gate,
  )
  const queryPort = new IndexedDbSavedTabsQueryAdapter(snapshotReader)
  const changePort = createBroadcastChannelPersistenceChangeAdapter()
  const unitOfWorkPort = createSavedTabsWriter(
    { connectionManager, operationGate: gate },
    changePort,
  )
  const deps: IndexedDbSavedTabsDataPlaneDeps = {
    ...createIndexedDbSavedTabsExternalDeps(
      createPersistenceChangeStorageAdapter(changePort),
      presentationOptions,
    ),
    queryPort,
    unitOfWorkPort,
  }
  return {
    deps,
    session: new IndexedDbSavedTabsSessionService({
      readWithExpiredUrls: async () =>
        snapshotReader.readVerifiedSavedTabsWithExpiredUrls(),
      snapshotReaderPort: snapshotReader,
      unitOfWorkPort,
    }),
  }
}

export const createIndexedDbSavedTabsUseCases = (
  options: CreateIndexedDbSavedTabsUseCasesOptions,
  semanticSearch?: SavedTabsUseCases['semanticSearch'],
): SavedTabsUseCases => {
  const runtime = createNativeIndexedDbSavedTabsRuntime(options)
  const createSessionUseCases = (state: IndexedDbSavedTabsMutableState) =>
    createApplicationSavedTabsUseCases(
      createNativeSavedTabsPersistenceAdapters(state, runtime.deps),
    )
  const openSavedUrl: SavedTabsUseCases['openSavedUrl'] = async (command) =>
    runtime.session.run(
      async (state) => createSessionUseCases(state).openSavedUrl(command),
      (_error, result) => {
        throw new UrlOpeningPostProcessingError([result.openedUrl])
      },
    )
  const openAllSavedUrls: SavedTabsUseCases['openAllSavedUrls'] = async (
    command,
    openingOptions,
  ) =>
    runtime.session.run(
      async (state) =>
        createSessionUseCases(state).openAllSavedUrls(command, openingOptions),
      (_error, result) => {
        throw new UrlOpeningPostProcessingError(
          result.openedUrls,
          result.failedUrls,
          result.cancelledUrls,
        )
      },
    )
  const moveUrlBetweenCustomProjects: SavedTabsUseCases['moveUrlBetweenCustomProjects'] =
    async (command) => {
      const { undo } = await runtime.session.runUndoable(async (state) =>
        createSessionUseCases(state).moveUrlBetweenCustomProjects(command),
      )
      return undo
    }
  const deleteCustomProject: SavedTabsUseCases['deleteCustomProject'] = async (
    command,
  ) => {
    const { result, undo } = await runtime.session.runUndoable(
      async (state) =>
        createSessionUseCases(state).deleteCustomProject(command),
      (records) =>
        mergeDeletedProject({ ...records, projectId: command.projectId }),
    )
    return { ...result, ...(undo ? { undo } : {}) }
  }
  // Query 専用ポートで読み取り操作を実行する。
  const createSessionQueries = (state: IndexedDbSavedTabsMutableState) =>
    createSavedTabsQueries(
      createNativeSavedTabsQueryAdapters(
        state,
        runtime.deps.userSettingsRepository,
      ),
    )
  // 明示的なoperation map。追加した必須use-caseの未配線は型検査で失敗する。
  return {
    ...(semanticSearch === undefined ? {} : { semanticSearch }),
    openSavedUrl,
    openAllSavedUrls,
    moveUrlBetweenCustomProjects,
    setSavedUrlFavorite: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).setSavedUrlFavorite(...args),
      ),
    deleteSite: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).deleteSite(...args),
      ),
    deleteSites: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).deleteSites(...args),
      ),
    deleteTabGroup: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).deleteTabGroup(...args),
      ),
    deleteTabGroups: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).deleteTabGroups(...args),
      ),
    prepareTabGroupDeletion: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).prepareTabGroupDeletion(...args),
      ),
    prepareTabGroupsDeletion: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).prepareTabGroupsDeletion(...args),
      ),
    deleteSavedUrl: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).deleteSavedUrl(...args),
      ),
    deleteSavedUrls: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).deleteSavedUrls(...args),
      ),
    deleteSelectedSavedUrls: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).deleteSelectedSavedUrls(...args),
      ),
    restoreOpenedUrlsSnapshot: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).restoreOpenedUrlsSnapshot(...args),
      ),
    restoreOpenedUrlsSnapshotView: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).restoreOpenedUrlsSnapshotView(...args),
      ),
    syncCategoryAssignments: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).syncCategoryAssignments(...args),
      ),
    removeUnreferencedUrlRecords: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).removeUnreferencedUrlRecords(...args),
      ),
    removeUrlsFromCustomProjects: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).removeUrlsFromCustomProjects(...args),
      ),
    buildSavedTabsSnapshot: async (...args) =>
      runtime.session.runQuery(async (state) =>
        createSessionQueries(state).buildSavedTabsSnapshot(...args),
      ),
    reorderTabGroups: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).reorderTabGroups(...args),
      ),
    reorderParentCategories: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).reorderParentCategories(...args),
      ),
    removeSubCategoryFromTabGroups: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).removeSubCategoryFromTabGroups(...args),
      ),
    reorderTabGroupUrls: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).reorderTabGroupUrls(...args),
      ),
    loadTabGroupsWithUrls: async (...args) =>
      runtime.session.runQuery(async (state) =>
        createSessionQueries(state).loadTabGroupsWithUrls(...args),
      ),
    loadTabGroupUrls: async (...args) =>
      runtime.session.runQuery(async (state) =>
        createSessionQueries(state).loadTabGroupUrls(...args),
      ),
    findUrlRecordByUrl: async (...args) =>
      runtime.session.runQuery(async (state) =>
        createSessionQueries(state).findUrlRecordByUrl(...args),
      ),
    setCategoryKeywords: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).setCategoryKeywords(...args),
      ),
    addCategoryKeyword: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).addCategoryKeyword(...args),
      ),
    renameParentCategory: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).renameParentCategory(...args),
      ),
    addDomainToParentCategory: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).addDomainToParentCategory(...args),
      ),
    removeDomainFromParentCategory: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).removeDomainFromParentCategory(...args),
      ),
    moveDomainBetweenCategories: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).moveDomainBetweenCategories(...args),
      ),
    reorderDomainsInCategory: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).reorderDomainsInCategory(...args),
      ),
    removeDomainsFromParentCategories: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).removeDomainsFromParentCategories(...args),
      ),
    createParentCategory: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).createParentCategory(...args),
      ),
    deleteParentCategory: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).deleteParentCategory(...args),
      ),
    assignDomainToCategory: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).assignDomainToCategory(...args),
      ),
    createCustomProject: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).createCustomProject(...args),
      ),
    deleteCustomProject,
    updateCustomProjectName: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).updateCustomProjectName(...args),
      ),
    addUrlToCustomProject: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).addUrlToCustomProject(...args),
      ),
    removeUrlFromCustomProject: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).removeUrlFromCustomProject(...args),
      ),
    removeUrlsFromCustomProject: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).removeUrlsFromCustomProject(...args),
      ),
    setCustomProjectUrlCategory: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).setCustomProjectUrlCategory(...args),
      ),
    updateCustomProjectCategoryOrder: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).updateCustomProjectCategoryOrder(...args),
      ),
    reorderCustomProjectUrls: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).reorderCustomProjectUrls(...args),
      ),
    renameCustomProjectCategory: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).renameCustomProjectCategory(...args),
      ),
    updateCustomProjectKeywords: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).updateCustomProjectKeywords(...args),
      ),
    addCategoryToCustomProject: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).addCategoryToCustomProject(...args),
      ),
    removeCategoryFromCustomProject: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).removeCategoryFromCustomProject(...args),
      ),
    getCustomProjects: async (...args) =>
      runtime.session.runQuery(async (state) =>
        createSessionQueries(state).getCustomProjects(...args),
      ),
    getCustomProjectOrder: async (...args) =>
      runtime.session.runQuery(async (state) =>
        createSessionQueries(state).getCustomProjectOrder(...args),
      ),
    getCustomProjectUndoSnapshot: async (...args) =>
      runtime.session.runQuery(async (state) =>
        createSessionQueries(state).getCustomProjectUndoSnapshot(...args),
      ),
    getCustomProjectRaws: async (...args) =>
      runtime.session.runQuery(async (state) =>
        createSessionQueries(state).getCustomProjectRaws(...args),
      ),
    saveCustomProjectOrder: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).saveCustomProjectOrder(...args),
      ),
    saveCustomProjects: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).saveCustomProjects(...args),
      ),
    restoreCustomProjectsSnapshot: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).restoreCustomProjectsSnapshot(...args),
      ),
    getProjectSearchUrls: async (...args) =>
      runtime.session.runQuery(async (state) =>
        createSessionQueries(state).getProjectSearchUrls(...args),
      ),
    getProjectUrls: async (...args) =>
      runtime.session.runQuery(async (state) =>
        createSessionQueries(state).getProjectUrls(...args),
      ),
    getSavedTabsPageData: async (...args) =>
      runtime.session.runQuery(async (state) =>
        createSessionQueries(state).getSavedTabsPageData(...args),
      ),
    getSavedTabs: async (...args) =>
      runtime.session.runQuery(async (state) =>
        createSessionQueries(state).getSavedTabs(...args),
      ),
    repairTabGroupParentCategoryIds: async (...args) =>
      runtime.session.run(async (state) =>
        createSessionUseCases(state).repairTabGroupParentCategoryIds(...args),
      ),
  }
}
