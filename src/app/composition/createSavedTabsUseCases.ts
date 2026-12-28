import type { SavedTabsPresentationPorts } from '@/contexts/saved-tabs/application/ports/SavedTabsPresentationPorts'
import type { SavedTabsUseCases } from '@/contexts/saved-tabs/application/SavedTabsUseCases'
import { createOpenSavedTabsService } from '@/contexts/saved-tabs/application/services/OpenSavedTabsService'
import { createSemanticSearchService } from '@/contexts/saved-tabs/application/services/SemanticSearchService'
import { createChromeOpenTabsAdapter } from '@/contexts/saved-tabs/infrastructure/browser/ChromeOpenTabsAdapter'
import { createChromeSavedTabsSearchHistory } from '@/contexts/saved-tabs/infrastructure/browser/ChromeSavedTabsSearchHistory'
import { createChromeSavedTabsSortPreferences } from '@/contexts/saved-tabs/infrastructure/browser/ChromeSavedTabsSortPreferencesAdapter'
import type { CreateSavedTabsUseCasesDepsOptions } from '@/contexts/saved-tabs/infrastructure/composition/createIndexedDbSavedTabsExternalDeps'
import {
  createIndexedDbSavedTabsUseCases,
  createNativeIndexedDbSavedTabsRuntime,
} from '@/contexts/saved-tabs/infrastructure/composition/createIndexedDbSavedTabsUseCases'
import { createSemanticSearchSource } from '@/contexts/saved-tabs/infrastructure/composition/createSemanticSearchSource'
import { createNativeCategoryAssignmentPort } from '@/contexts/saved-tabs/infrastructure/composition/NativeSavedTabsPersistenceAdapters'
import { getPersistenceBootstrapRuntime } from '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime'
import { createOllamaEmbeddingProvider } from '@/contexts/saved-tabs/infrastructure/embedding/OllamaEmbeddingAdapter'
import { IndexedDbSemanticIndexRepository } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbSemanticIndexRepository'
import { getUserSettings } from '@/lib/storage/settings'

export type CreateSavedTabsUseCasesOptions = CreateSavedTabsUseCasesDepsOptions

/** Production composition has one authoritative persistence backend. */
export const createSavedTabsUseCases = (
  options: CreateSavedTabsUseCasesOptions = {},
  semanticSearch?: SavedTabsUseCases['semanticSearch'],
): SavedTabsUseCases => {
  const runtime = getPersistenceBootstrapRuntime()
  return createIndexedDbSavedTabsUseCases(
    {
      connectionManager: runtime.connectionManager,
      operationGate: runtime.operationGate,
      presentationOptions: options,
    },
    semanticSearch,
  )
}

export const createSavedTabsPresentationComposition = (
  options: CreateSavedTabsUseCasesOptions = {},
): {
  readonly deps: SavedTabsPresentationPorts
  readonly useCases: SavedTabsUseCases
} => {
  const runtime = getPersistenceBootstrapRuntime()
  const native = createNativeIndexedDbSavedTabsRuntime({
    connectionManager: runtime.connectionManager,
    operationGate: runtime.operationGate,
    presentationOptions: options,
  })
  return {
    deps: {
      openSavedTabsPort: createOpenSavedTabsService(
        createChromeOpenTabsAdapter(),
      ),
      sortPreferencesPort: createChromeSavedTabsSortPreferences(),
      searchHistoryPort: createChromeSavedTabsSearchHistory(),
      browserTabPort: native.deps.browserTabPort,
      browserWindowPort: native.deps.browserWindowPort,
      messagingPort: native.deps.messagingPort,
      storageChangePort: native.deps.storageChangePort,
      categoryAssignmentPort: {
        saveParentCategories: async (categories) =>
          native.session.run(async (state) => {
            await createNativeCategoryAssignmentPort(
              state,
              native.deps,
            ).saveParentCategories(categories)
          }),
        saveTabGroups: async (tabGroups, expectedGroup) =>
          native.session.run(async (state) => {
            await createNativeCategoryAssignmentPort(
              state,
              native.deps,
            ).saveTabGroups(tabGroups, expectedGroup)
          }),
      },
    },
    useCases: createSavedTabsUseCases(
      options,
      createSemanticSearchService(
        createSemanticSearchSource(runtime),
        new IndexedDbSemanticIndexRepository(),
        createOllamaEmbeddingProvider({
          getBaseUrl: async () => (await getUserSettings()).ollamaBaseUrl,
        }),
      ),
    ),
  }
}
