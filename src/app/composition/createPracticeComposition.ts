import type {
  PracticeBrowserAction,
  PracticeSeed,
  PracticeSnapshotDto,
} from '@/contexts/academy/application/dto/PracticeSessionDto'
import { createPracticeSeed } from '@/contexts/academy/infrastructure/practice/practiceSeed'
/* eslint-disable typescript/require-await -- memory ports preserve the asynchronous application contracts without external I/O */
import { createSavedTabsUseCases } from '@/contexts/saved-tabs/application/createSavedTabsUseCases'
import type { SavedTabsPresentationPorts } from '@/contexts/saved-tabs/application/ports/SavedTabsPresentationPorts'
import type { SortOrder } from '@/contexts/saved-tabs/application/ports/SavedTabsSortPreferencesPort'
import type { TypedSavedTabsStorageChange } from '@/contexts/saved-tabs/application/ports/StorageChangePort'
import type { SavedTabsUseCases } from '@/contexts/saved-tabs/application/SavedTabsUseCases'
import type { SavedTabsUseCasesDeps } from '@/contexts/saved-tabs/application/SavedTabsUseCasesDeps'
import { defaultUserSettings } from '@/contexts/saved-tabs/domain/services/UserSettingsDefaults'
import type { IndexedDbSavedTabsMutableState } from '@/contexts/saved-tabs/infrastructure/composition/IndexedDbSavedTabsSessionService'
import { createNativeSavedTabsPersistenceAdapters } from '@/contexts/saved-tabs/infrastructure/composition/NativeSavedTabsPersistenceAdapters'

const PRACTICE_TIME = 1_700_000_000_000
const PRACTICE_HISTORY_LIMIT = 50

type ExternalDeps = Pick<
  SavedTabsUseCasesDeps,
  | 'browserTabPort'
  | 'browserWindowPort'
  | 'clock'
  | 'idGenerator'
  | 'messagingPort'
  | 'storageChangePort'
  | 'userSettingsRepository'
>

type PracticeSession = {
  state: IndexedDbSavedTabsMutableState
  actions: PracticeBrowserAction[]
  settings: SavedTabsUseCasesDeps['userSettingsRepository'] extends {
    findAll: () => Promise<infer Settings>
  }
    ? Settings
    : never
  queue: Promise<void>
  nextId: number
}

export type PracticeComposition = {
  readonly deps: SavedTabsPresentationPorts
  readonly useCases: SavedTabsUseCases
  readonly getSnapshot: () => PracticeSnapshotDto
  readonly getBrowserActions: () => readonly PracticeBrowserAction[]
  readonly subscribe: (listener: () => void) => () => void
  readonly resetPracticeSession: (
    lessonId?: string,
    stepId?: string,
    seed?: PracticeSeed,
  ) => Promise<void>
  readonly captureCheckpoint: () => () => Promise<void>
  readonly dispose: () => void
}

const createSession = (seed: PracticeSeed): PracticeSession => {
  const fixture = createPracticeSeed(seed)
  return {
    actions: [],
    nextId: 0,
    queue: Promise.resolve(),
    settings: structuredClone(defaultUserSettings),
    state: {
      categories: [...fixture.categories],
      collections: [...fixture.collections],
      groups: [...fixture.groups],
      memberships: [...fixture.memberships],
      urls: [...fixture.urls],
    },
  }
}

const waitForPracticeWork = async (work: Promise<unknown>): Promise<void> => {
  try {
    await work
  } catch {
    // The operation's caller still receives the rejection through its own promise.
  }
}

/**
 * The only dependencies are memory and the existing saved-tabs domain/use cases.
 * There is deliberately no production factory or browser-global fallback.
 */
/** Practice 用 operation の実行器。session の直列化と差し替えを担う。 */
type PracticeOperationRunner = <Result>(
  operation: (
    session: PracticeSession,
    repositories: SavedTabsUseCasesDeps,
  ) => Promise<Result> | Result,
) => Promise<Result>

// 明示的な operation map。必須 operation の追加漏れは型検査で失敗する。
// 各関数は生成時に一度だけ作られ、hook が依存する同一性を保つ。
const createPracticeUseCases = (
  run: PracticeOperationRunner,
): SavedTabsUseCases => ({
  openSavedUrl: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).openSavedUrl(...args),
    ),
  openAllSavedUrls: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).openAllSavedUrls(...args),
    ),
  moveUrlBetweenCustomProjects: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).moveUrlBetweenCustomProjects(
        ...args,
      ),
    ),
  setSavedUrlFavorite: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).setSavedUrlFavorite(...args),
    ),
  deleteSite: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).deleteSite(...args),
    ),
  deleteSites: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).deleteSites(...args),
    ),
  deleteTabGroup: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).deleteTabGroup(...args),
    ),
  deleteTabGroups: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).deleteTabGroups(...args),
    ),
  prepareTabGroupDeletion: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).prepareTabGroupDeletion(...args),
    ),
  prepareTabGroupsDeletion: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).prepareTabGroupsDeletion(...args),
    ),
  deleteSavedUrl: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).deleteSavedUrl(...args),
    ),
  deleteSavedUrls: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).deleteSavedUrls(...args),
    ),
  deleteSelectedSavedUrls: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).deleteSelectedSavedUrls(...args),
    ),
  restoreOpenedUrlsSnapshot: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).restoreOpenedUrlsSnapshot(...args),
    ),
  restoreOpenedUrlsSnapshotView: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).restoreOpenedUrlsSnapshotView(
        ...args,
      ),
    ),
  syncCategoryAssignments: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).syncCategoryAssignments(...args),
    ),
  removeUnreferencedUrlRecords: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).removeUnreferencedUrlRecords(
        ...args,
      ),
    ),
  removeUrlsFromCustomProjects: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).removeUrlsFromCustomProjects(
        ...args,
      ),
    ),
  buildSavedTabsSnapshot: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).buildSavedTabsSnapshot(...args),
    ),
  reorderTabGroups: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).reorderTabGroups(...args),
    ),
  reorderParentCategories: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).reorderParentCategories(...args),
    ),
  removeSubCategoryFromTabGroups: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).removeSubCategoryFromTabGroups(
        ...args,
      ),
    ),
  reorderTabGroupUrls: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).reorderTabGroupUrls(...args),
    ),
  loadTabGroupsWithUrls: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).loadTabGroupsWithUrls(...args),
    ),
  loadTabGroupUrls: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).loadTabGroupUrls(...args),
    ),
  findUrlRecordByUrl: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).findUrlRecordByUrl(...args),
    ),
  setCategoryKeywords: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).setCategoryKeywords(...args),
    ),
  addCategoryKeyword: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).addCategoryKeyword(...args),
    ),
  renameParentCategory: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).renameParentCategory(...args),
    ),
  addDomainToParentCategory: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).addDomainToParentCategory(...args),
    ),
  removeDomainFromParentCategory: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).removeDomainFromParentCategory(
        ...args,
      ),
    ),
  moveDomainBetweenCategories: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).moveDomainBetweenCategories(
        ...args,
      ),
    ),
  reorderDomainsInCategory: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).reorderDomainsInCategory(...args),
    ),
  removeDomainsFromParentCategories: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).removeDomainsFromParentCategories(
        ...args,
      ),
    ),
  createParentCategory: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).createParentCategory(...args),
    ),
  deleteParentCategory: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).deleteParentCategory(...args),
    ),
  assignDomainToCategory: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).assignDomainToCategory(...args),
    ),
  createCustomProject: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).createCustomProject(...args),
    ),
  deleteCustomProject: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).deleteCustomProject(...args),
    ),
  updateCustomProjectName: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).updateCustomProjectName(...args),
    ),
  addUrlToCustomProject: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).addUrlToCustomProject(...args),
    ),
  removeUrlFromCustomProject: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).removeUrlFromCustomProject(...args),
    ),
  removeUrlsFromCustomProject: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).removeUrlsFromCustomProject(
        ...args,
      ),
    ),
  setCustomProjectUrlCategory: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).setCustomProjectUrlCategory(
        ...args,
      ),
    ),
  updateCustomProjectCategoryOrder: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).updateCustomProjectCategoryOrder(
        ...args,
      ),
    ),
  reorderCustomProjectUrls: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).reorderCustomProjectUrls(...args),
    ),
  renameCustomProjectCategory: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).renameCustomProjectCategory(
        ...args,
      ),
    ),
  updateCustomProjectKeywords: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).updateCustomProjectKeywords(
        ...args,
      ),
    ),
  addCategoryToCustomProject: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).addCategoryToCustomProject(...args),
    ),
  removeCategoryFromCustomProject: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).removeCategoryFromCustomProject(
        ...args,
      ),
    ),
  getCustomProjects: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).getCustomProjects(...args),
    ),
  getCustomProjectOrder: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).getCustomProjectOrder(...args),
    ),
  getCustomProjectUndoSnapshot: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).getCustomProjectUndoSnapshot(
        ...args,
      ),
    ),
  getCustomProjectRaws: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).getCustomProjectRaws(...args),
    ),
  saveCustomProjectOrder: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).saveCustomProjectOrder(...args),
    ),
  saveCustomProjects: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).saveCustomProjects(...args),
    ),
  restoreCustomProjectsSnapshot: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).restoreCustomProjectsSnapshot(
        ...args,
      ),
    ),
  getProjectSearchUrls: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).getProjectSearchUrls(...args),
    ),
  getProjectUrls: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).getProjectUrls(...args),
    ),
  getSavedTabsPageData: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).getSavedTabsPageData(...args),
    ),
  getSavedTabs: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).getSavedTabs(...args),
    ),
  repairTabGroupParentCategoryIds: async (...args) =>
    run(async (_session, repositories) =>
      createSavedTabsUseCases(repositories).repairTabGroupParentCategoryIds(
        ...args,
      ),
    ),
})

export const createPracticeComposition = (
  initialSeed: PracticeSeed = 'saved',
): PracticeComposition => {
  let current = createSession(initialSeed)
  let disposed = false
  const listeners = new Set<() => void>()
  const storageListeners = new Set<
    (changes: readonly TypedSavedTabsStorageChange[]) => void
  >()
  const sortPreferences = new Map<string, SortOrder>()
  const sortListeners = new Map<string, Set<(order: SortOrder) => void>>()
  const historyListeners = new Set<(removed: readonly string[]) => void>()
  let searchHistory: string[] = []

  const ensureActive = (session = current): void => {
    if (disposed || session !== current) {
      throw new Error('Academy practice session has ended')
    }
  }
  const notify = (): void => {
    for (const listener of listeners) {
      listener()
    }
  }
  const storageChangePort: SavedTabsUseCasesDeps['storageChangePort'] = {
    subscribe: (listener) => {
      storageListeners.add(listener)
      return () => storageListeners.delete(listener)
    },
  }
  const externalFor = (
    session: PracticeSession,
    owner: PracticeSession = current,
  ): ExternalDeps => ({
    browserTabPort: {
      open: async (input) => {
        ensureActive(owner)
        session.actions.push({ type: 'open', urls: [input.url] })
        return { url: input.url }
      },
    },
    browserWindowPort: {
      openWithUrls: async (input) => {
        ensureActive(owner)
        session.actions.push({ type: 'window', urls: [...input.urls] })
        return { urls: [...input.urls], windowId: 1 }
      },
    },
    clock: { now: () => PRACTICE_TIME },
    idGenerator: { generate: () => `practice-created-${session.nextId++}` },
    messagingPort: { send: async () => undefined },
    storageChangePort,
    userSettingsRepository: {
      findAll: async () => structuredClone(session.settings),
      save: async (settings) => {
        ensureActive(owner)
        session.settings = structuredClone(settings)
      },
    },
  })
  const publishChanges = async (session: PracticeSession): Promise<void> => {
    const repositories = createNativeSavedTabsPersistenceAdapters(
      session.state,
      externalFor(session),
    )
    const [groups, parents, projects, order] = await Promise.all([
      repositories.tabGroupRepository.findAll(),
      repositories.parentCategoryRepository.findAll(),
      repositories.customProjectRepository.findAll(),
      repositories.customProjectRepository.findOrder(),
    ])
    ensureActive(session)
    const changes: readonly TypedSavedTabsStorageChange[] = [
      {
        key: 'savedTabs',
        kind: 'parsed',
        oldValue: null,
        payload: [...groups],
      },
      {
        key: 'parentCategories',
        kind: 'parsed',
        oldValue: null,
        payload: [...parents],
      },
      {
        key: 'customProjects',
        kind: 'parsed',
        oldValue: null,
        payload: [...projects],
      },
      {
        key: 'customProjectOrder',
        kind: 'parsed',
        oldValue: null,
        payload: [...order],
      },
      { key: 'urls', kind: 'noPayload', oldValue: null, newValue: null },
    ]
    for (const listener of storageListeners) {
      listener(changes)
    }
    notify()
  }
  const run = async <Result>(
    operation: (
      session: PracticeSession,
      repositories: SavedTabsUseCasesDeps,
    ) => Result | Promise<Result>,
  ): Promise<Result> => {
    const source = current
    const work = source.queue.then(async () => {
      ensureActive(source)
      const working: PracticeSession = {
        ...source,
        actions: structuredClone(source.actions),
        settings: structuredClone(source.settings),
        state: structuredClone(source.state),
      }
      const before = JSON.stringify([
        source.state,
        source.settings,
        source.actions,
      ])
      const result = await operation(
        working,
        createNativeSavedTabsPersistenceAdapters(
          working.state,
          externalFor(working),
        ),
      )
      ensureActive(source)
      source.state = working.state
      source.actions = working.actions
      source.settings = working.settings
      source.nextId = working.nextId
      if (
        before !==
        JSON.stringify([source.state, source.settings, source.actions])
      ) {
        await publishChanges(source)
      }
      return result
    })
    source.queue = waitForPracticeWork(work)
    return work
  }
  const useCases = createPracticeUseCases(run)
  const recordHistory = async (query: string): Promise<string[]> => {
    ensureActive()
    const term = query.trim()
    if (term) {
      searchHistory = [
        term,
        ...searchHistory.filter((item) => item !== term),
      ].slice(0, PRACTICE_HISTORY_LIMIT)
    }
    return [...searchHistory]
  }
  const deps: SavedTabsPresentationPorts = {
    browserTabPort: {
      open: async (input) =>
        run(async (session) => externalFor(session).browserTabPort.open(input)),
    },
    categoryAssignmentPort: {
      saveParentCategories: async (categories) =>
        run(async (_session, repos) =>
          repos.categoryAssignmentPort.saveParentCategories(categories),
        ),
      saveTabGroups: async (groups, expectedGroup) =>
        run(async (_session, repos) =>
          repos.categoryAssignmentPort.saveTabGroups(groups, expectedGroup),
        ),
    },
    messagingPort: { send: async () => undefined },
    openSavedTabsPort: {
      getSnapshot: () => false,
      subscribe: () => () => undefined,
      getOpenUrlsSnapshot: () => [],
      subscribeOpenUrls: () => () => undefined,
    },
    searchHistoryPort: {
      read: async () => [...searchHistory],
      record: recordHistory,
      schedule: async (query, signal) =>
        signal.aborted ? [...searchHistory] : recordHistory(query),
      remove: async (query) => {
        ensureActive()
        searchHistory = searchHistory.filter((item) => item !== query)
        for (const listener of historyListeners) {
          listener([query])
        }
        return [...searchHistory]
      },
      subscribe: (listener) => {
        historyListeners.add(listener)
        return () => historyListeners.delete(listener)
      },
    },
    sortPreferencesPort: {
      read: async (scope, id) =>
        sortPreferences.get(`${scope}:${id}`) ?? 'default',
      write: async (scope, id, order) => {
        ensureActive()
        const key = `${scope}:${id}`
        sortPreferences.set(key, order)
        for (const listener of sortListeners.get(key) ?? []) {
          listener(order)
        }
      },
      subscribe: (scope, id, listener) => {
        const key = `${scope}:${id}`
        const subscriptions = sortListeners.get(key) ?? new Set()
        subscriptions.add(listener)
        sortListeners.set(key, subscriptions)
        return () => subscriptions.delete(listener)
      },
    },
    storageChangePort,
  }
  return {
    deps,
    useCases,
    captureCheckpoint: () => {
      ensureActive()
      const saved = structuredClone({
        state: current.state,
        actions: current.actions,
        settings: current.settings,
        nextId: current.nextId,
      })
      return async () => {
        ensureActive()
        // A new session identity rejects in-flight work from the abandoned step.
        current = { ...structuredClone(saved), queue: Promise.resolve() }
        sortPreferences.clear()
        searchHistory = []
        const session = current
        const delivery = publishChanges(session)
        session.queue = waitForPracticeWork(delivery)
        await delivery
      }
    },
    getSnapshot: () => structuredClone(current.state),
    getBrowserActions: () => structuredClone(current.actions),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    resetPracticeSession: async (_lessonId, _stepId, seed = initialSeed) => {
      ensureActive()
      current = createSession(seed)
      const session = current
      const previousHistory = searchHistory
      sortPreferences.clear()
      searchHistory = []
      for (const subscriptions of sortListeners.values()) {
        for (const listener of subscriptions) {
          listener('default')
        }
      }
      for (const listener of historyListeners) {
        listener(previousHistory)
      }
      // Callers await delivery, including lifecycle cancellation and listener
      // failures. Reset never launches an unobserved publication promise.
      const delivery = publishChanges(session)
      session.queue = waitForPracticeWork(delivery)
      await delivery
    },
    dispose: () => {
      disposed = true
      current = createSession('empty')
      listeners.clear()
      storageListeners.clear()
      sortListeners.clear()
      sortPreferences.clear()
      historyListeners.clear()
      searchHistory = []
    },
  }
}
