import { createSavedTabsQueries, createSavedTabsUseCases as createApplicationSavedTabsUseCases } from '@/contexts/saved-tabs/application/createSavedTabsUseCases'
import { UrlOpeningPostProcessingError } from '@/contexts/saved-tabs/application/errors/UrlOpeningPostProcessingError'
import type { IndexedDbSavedTabsDataPlaneDeps } from '@/contexts/saved-tabs/application/IndexedDbSavedTabsDataPlaneDeps'
import type { PersistenceOperationGatePort } from '@/contexts/saved-tabs/application/ports/PersistenceBootstrapPort'
import type { SavedTabsUseCases } from '@/contexts/saved-tabs/application/SavedTabsUseCases'
import { createBroadcastChannelPersistenceChangeAdapter } from '@/contexts/saved-tabs/infrastructure/browser/BroadcastChannelPersistenceChangeAdapter'
import { createPersistenceChangeStorageAdapter } from '@/contexts/saved-tabs/infrastructure/browser/PersistenceChangeStorageAdapter'
import { createSystemIdGenerator } from '@/contexts/saved-tabs/infrastructure/browser/SystemIdGeneratorAdapter'
import type { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { IndexedDbPersistenceUnitOfWork } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork'
import { IndexedDbSavedTabsQueryAdapter } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbSavedTabsQueryAdapter'
import { logger } from '@/lib/logging/logger'

import { createIndexedDbSavedTabsExternalDeps } from './createIndexedDbSavedTabsExternalDeps'
import type { CreateSavedTabsUseCasesDepsOptions } from './createIndexedDbSavedTabsExternalDeps'
import { createNotifyingPersistenceV2UnitOfWork } from './createNotifyingPersistenceV2UnitOfWork'
import { IndexedDbSavedTabsSessionService } from './IndexedDbSavedTabsSessionService'
import type { IndexedDbSavedTabsMutableState } from './IndexedDbSavedTabsSessionService'
import { createNativeSavedTabsPersistenceAdapters, createNativeSavedTabsQueryAdapters } from './NativeSavedTabsPersistenceAdapters'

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
  const unitOfWorkPort = createNotifyingPersistenceV2UnitOfWork({
    changePort,
    idGenerator: createSystemIdGenerator(),
    onNotificationFailure: (diagnostic) => {
      logger.error('persistence_notification_failed_after_commit', diagnostic)
    },
    unitOfWork: new IndexedDbPersistenceUnitOfWork(connectionManager, gate),
  })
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
  // Query 専用ポートで読み取り操作を実行する。
  const createSessionQueries = (state: IndexedDbSavedTabsMutableState) =>
    createSavedTabsQueries(createNativeSavedTabsQueryAdapters(state, runtime.deps.userSettingsRepository))
  // 明示的なoperation map。追加した必須use-caseの未配線は型検査で失敗する。
  return {
    ...(semanticSearch === undefined ? {} : { semanticSearch }),
    openSavedUrl,
    openAllSavedUrls,
    moveUrlBetweenCustomProjects,
    setSavedUrlFavorite: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).setSavedUrlFavorite(...args),
      ),
    deleteTabGroup: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).deleteTabGroup(...args),
      ),
    deleteTabGroups: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).deleteTabGroups(...args),
      ),
    prepareTabGroupDeletion: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).prepareTabGroupDeletion(...args),
      ),
    prepareTabGroupsDeletion: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).prepareTabGroupsDeletion(...args),
      ),
    deleteSavedUrl: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).deleteSavedUrl(...args),
      ),
    deleteSavedUrls: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).deleteSavedUrls(...args),
      ),
    deleteSelectedSavedUrls: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).deleteSelectedSavedUrls(...args),
      ),
    restoreOpenedUrlsSnapshot: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).restoreOpenedUrlsSnapshot(...args),
      ),
    restoreOpenedUrlsSnapshotView: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).restoreOpenedUrlsSnapshotView(...args),
      ),
    syncCategoryAssignments: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).syncCategoryAssignments(...args),
      ),
    removeUnreferencedUrlRecords: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).removeUnreferencedUrlRecords(...args),
      ),
    removeUrlsFromCustomProjects: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).removeUrlsFromCustomProjects(...args),
      ),
    buildSavedTabsSnapshot: (...args) =>
      runtime.session.runQuery((state) =>
        createSessionQueries(state).buildSavedTabsSnapshot(...args),
      ),
    reorderTabGroups: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).reorderTabGroups(...args),
      ),
    reorderParentCategories: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).reorderParentCategories(...args),
      ),
    removeSubCategoryFromTabGroups: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).removeSubCategoryFromTabGroups(...args),
      ),
    reorderTabGroupUrls: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).reorderTabGroupUrls(...args),
      ),
    loadTabGroupsWithUrls: (...args) =>
      runtime.session.runQuery((state) =>
        createSessionQueries(state).loadTabGroupsWithUrls(...args),
      ),
    loadTabGroupUrls: (...args) =>
      runtime.session.runQuery((state) =>
        createSessionQueries(state).loadTabGroupUrls(...args),
      ),
    findUrlRecordByUrl: (...args) =>
      runtime.session.runQuery((state) =>
        createSessionQueries(state).findUrlRecordByUrl(...args),
      ),
    setCategoryKeywords: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).setCategoryKeywords(...args),
      ),
    renameParentCategory: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).renameParentCategory(...args),
      ),
    addDomainToParentCategory: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).addDomainToParentCategory(...args),
      ),
    removeDomainFromParentCategory: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).removeDomainFromParentCategory(...args),
      ),
    moveDomainBetweenCategories: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).moveDomainBetweenCategories(...args),
      ),
    reorderDomainsInCategory: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).reorderDomainsInCategory(...args),
      ),
    removeDomainsFromParentCategories: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).removeDomainsFromParentCategories(...args),
      ),
    createParentCategory: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).createParentCategory(...args),
      ),
    deleteParentCategory: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).deleteParentCategory(...args),
      ),
    assignDomainToCategory: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).assignDomainToCategory(...args),
      ),
    createCustomProject: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).createCustomProject(...args),
      ),
    deleteCustomProject: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).deleteCustomProject(...args),
      ),
    updateCustomProjectName: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).updateCustomProjectName(...args),
      ),
    addUrlToCustomProject: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).addUrlToCustomProject(...args),
      ),
    removeUrlFromCustomProject: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).removeUrlFromCustomProject(...args),
      ),
    removeUrlsFromCustomProject: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).removeUrlsFromCustomProject(...args),
      ),
    setCustomProjectUrlCategory: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).setCustomProjectUrlCategory(...args),
      ),
    updateCustomProjectCategoryOrder: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).updateCustomProjectCategoryOrder(...args),
      ),
    reorderCustomProjectUrls: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).reorderCustomProjectUrls(...args),
      ),
    renameCustomProjectCategory: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).renameCustomProjectCategory(...args),
      ),
    updateCustomProjectKeywords: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).updateCustomProjectKeywords(...args),
      ),
    addCategoryToCustomProject: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).addCategoryToCustomProject(...args),
      ),
    removeCategoryFromCustomProject: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).removeCategoryFromCustomProject(...args),
      ),
    getCustomProjects: (...args) =>
      runtime.session.runQuery((state) =>
        createSessionQueries(state).getCustomProjects(...args),
      ),
    getCustomProjectOrder: (...args) =>
      runtime.session.runQuery((state) =>
        createSessionQueries(state).getCustomProjectOrder(...args),
      ),
    getCustomProjectUndoSnapshot: (...args) =>
      runtime.session.runQuery((state) =>
        createSessionQueries(state).getCustomProjectUndoSnapshot(...args),
      ),
    getCustomProjectRaws: (...args) =>
      runtime.session.runQuery((state) =>
        createSessionQueries(state).getCustomProjectRaws(...args),
      ),
    saveCustomProjectOrder: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).saveCustomProjectOrder(...args),
      ),
    saveCustomProjects: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).saveCustomProjects(...args),
      ),
    restoreCustomProjectsSnapshot: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).restoreCustomProjectsSnapshot(...args),
      ),
    getProjectSearchUrls: (...args) =>
      runtime.session.runQuery((state) =>
        createSessionQueries(state).getProjectSearchUrls(...args),
      ),
    getProjectUrls: (...args) =>
      runtime.session.runQuery((state) =>
        createSessionQueries(state).getProjectUrls(...args),
      ),
    getSavedTabsPageData: (...args) =>
      runtime.session.runQuery((state) =>
        createSessionQueries(state).getSavedTabsPageData(...args),
      ),
    getSavedTabs: (...args) =>
      runtime.session.runQuery((state) =>
        createSessionQueries(state).getSavedTabs(...args),
      ),
    repairTabGroupParentCategoryIds: (...args) =>
      runtime.session.run((state) =>
        createSessionUseCases(state).repairTabGroupParentCategoryIds(...args),
      ),
  }
}
