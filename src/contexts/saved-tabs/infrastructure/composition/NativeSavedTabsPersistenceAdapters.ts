/* eslint-disable typescript/require-await -- in-memory state adapters preserve asynchronous repository and port contracts */
import type { SavedTabsQueryDeps } from '@/contexts/saved-tabs/application/createSavedTabsUseCases'
import type { CategoryAssignmentPort } from '@/contexts/saved-tabs/application/ports/CategoryAssignmentPort'
import type { CustomProjectsCommandService } from '@/contexts/saved-tabs/application/ports/CustomProjectsCommandService'
import type { SavedTabsTabGroupReadPort } from '@/contexts/saved-tabs/application/ports/SavedTabsTabGroupReadPort'
import type { SavedTabsUseCasesDeps } from '@/contexts/saved-tabs/application/SavedTabsUseCasesDeps'
import { createCustomProject } from '@/contexts/saved-tabs/domain/entities/CustomProject'
import { createParentCategory } from '@/contexts/saved-tabs/domain/entities/ParentCategory'
import type { ParentCategory } from '@/contexts/saved-tabs/domain/entities/ParentCategory'
import type {
  PersistenceV2Collection,
  PersistenceV2CollectionCategory,
  PersistenceV2CollectionMembership,
  PersistenceV2Url,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { createTabGroup } from '@/contexts/saved-tabs/domain/entities/TabGroup'
import { createUrlRecord } from '@/contexts/saved-tabs/domain/entities/UrlRecord'
import {
  normalizeParentCategories,
  normalizePersistenceUrls,
  normalizeUrlRecords,
} from '@/contexts/saved-tabs/domain/services/normalizeAggregateRecords'

import type { IndexedDbSavedTabsMutableState } from './IndexedDbSavedTabsSessionService'
import { preserveCategoryProjectionMetadata } from './preserveCategoryProjectionMetadata'

type ExternalDeps = Pick<
  SavedTabsUseCasesDeps,
  | 'browserTabPort'
  | 'browserWindowPort'
  | 'existingTabActivationPort'
  | 'clock'
  | 'idGenerator'
  | 'messagingPort'
  | 'storageChangePort'
  | 'userSettingsRepository'
>

type DomainCollection = PersistenceV2Collection & {
  readonly definition: Extract<
    PersistenceV2Collection['definition'],
    { readonly type: 'domain' }
  >
}

type CustomCollection = PersistenceV2Collection & {
  readonly definition: Extract<
    PersistenceV2Collection['definition'],
    { readonly type: 'custom' }
  >
}

const isDomainCollection = (
  collection: PersistenceV2Collection,
): collection is DomainCollection => collection.definition.type === 'domain'

const isCustomCollection = (
  collection: PersistenceV2Collection,
): collection is CustomCollection => collection.definition.type === 'custom'

const domainCollections = (
  state: IndexedDbSavedTabsMutableState,
): DomainCollection[] => state.collections.filter(isDomainCollection)

const compareDomainCollectionOrder = (
  left: Pick<DomainCollection, 'id' | 'sortOrder'>,
  right: Pick<DomainCollection, 'id' | 'sortOrder'>,
): number => left.sortOrder - right.sortOrder || left.id.localeCompare(right.id)

const orderedDomainCollections = (
  state: IndexedDbSavedTabsMutableState,
): DomainCollection[] =>
  domainCollections(state).toSorted(compareDomainCollectionOrder)

const customCollections = (
  state: IndexedDbSavedTabsMutableState,
): CustomCollection[] => state.collections.filter(isCustomCollection)

const categoriesFor = (
  state: IndexedDbSavedTabsMutableState,
  collectionId: string,
): PersistenceV2CollectionCategory[] =>
  state.categories
    .filter((category) => category.collectionId === collectionId)
    .toSorted((left, right) => left.sortOrder - right.sortOrder)

const findCategoryMatchingTitle = (
  title: string,
  categories: readonly PersistenceV2CollectionCategory[],
): PersistenceV2CollectionCategory | undefined => {
  const normalizedTitle = title.toLowerCase()
  return categories.find(({ keywords }) =>
    keywords.some(
      (keyword) =>
        keyword.length > 0 && normalizedTitle.includes(keyword.toLowerCase()),
    ),
  )
}

const membershipsFor = (
  state: IndexedDbSavedTabsMutableState,
  collectionId: string,
): PersistenceV2CollectionMembership[] =>
  state.memberships
    .filter((membership) => membership.collectionId === collectionId)
    .toSorted((left, right) => left.sortOrder - right.sortOrder)

// Rebuild for each repository read: commands may replace or append to state
// within the same session, so retaining this index would return stale joins.
const groupCollectionRecords = <
  Value extends { readonly collectionId: string },
>(
  records: readonly Value[],
): ReadonlyMap<string, readonly Value[]> => {
  const byCollection = new Map<string, Value[]>()
  for (const record of records) {
    const { collectionId } = record
    const group = byCollection.get(collectionId)
    if (group) {
      group.push(record)
    } else {
      byCollection.set(collectionId, [record])
    }
  }
  return byCollection
}

const replaceCollectionAggregates = (
  state: IndexedDbSavedTabsMutableState,
  type: PersistenceV2Collection['definition']['type'],
  aggregates: readonly {
    readonly collection: PersistenceV2Collection
    readonly collectionCategories: readonly PersistenceV2CollectionCategory[]
    readonly memberships: readonly PersistenceV2CollectionMembership[]
  }[],
): void => {
  const replacedIds = new Set(
    state.collections
      .filter((collection) => collection.definition.type === type)
      .map(({ id }) => id),
  )
  state.collections = [
    ...state.collections.filter(({ id }) => !replacedIds.has(id)),
    ...aggregates.map(({ collection }) => structuredClone(collection)),
  ]
  state.categories = [
    ...state.categories.filter(
      ({ collectionId }) => !replacedIds.has(collectionId),
    ),
    ...aggregates.flatMap(({ collectionCategories }) =>
      structuredClone(collectionCategories),
    ),
  ]
  state.memberships = [
    ...state.memberships.filter(
      ({ collectionId }) => !replacedIds.has(collectionId),
    ),
    ...aggregates.flatMap(({ memberships }) => structuredClone(memberships)),
  ]
}

const removeCollections = (
  state: IndexedDbSavedTabsMutableState,
  ids: ReadonlySet<string>,
): void => {
  state.collections = state.collections.filter(({ id }) => !ids.has(id))
  state.categories = state.categories.filter(
    ({ collectionId }) => !ids.has(collectionId),
  )
  state.memberships = state.memberships.filter(
    ({ collectionId }) => !ids.has(collectionId),
  )
}

const createTabGroupRepository = (
  state: IndexedDbSavedTabsMutableState,
): SavedTabsUseCasesDeps['tabGroupRepository'] => {
  const findAll = async () => {
    const categoriesByCollection = groupCollectionRecords(state.categories)
    const membershipsByCollection = groupCollectionRecords(state.memberships)
    return domainCollections(state)
      .toSorted((left, right) => left.sortOrder - right.sortOrder)
      .map((collection) =>
        createTabGroup({
          collection,
          collectionCategories: (
            categoriesByCollection.get(collection.id) ?? []
          ).toSorted((left, right) => left.sortOrder - right.sortOrder),
          memberships: (
            membershipsByCollection.get(collection.id) ?? []
          ).toSorted((left, right) => left.sortOrder - right.sortOrder),
        }),
      )
  }
  return {
    findAll,
    findById: async (id) =>
      (await findAll()).find((group) => group.collection.id === id) ?? null,
    findRawDomainById: async (id) =>
      domainCollections(state).find((collection) => collection.id === id)
        ?.definition.domain ?? null,
    findRawTabGroupById: async (id) => {
      const group = (await findAll()).find(
        (candidate) => candidate.collection.id === id,
      )
      return group ?? null
    },
    removeByIds: async (ids) => {
      removeCollections(state, new Set(ids))
    },
    saveAll: async (groups) => {
      replaceCollectionAggregates(state, 'domain', groups.map(createTabGroup))
    },
  }
}

const createCustomProjectRepository = (
  state: IndexedDbSavedTabsMutableState,
): SavedTabsUseCasesDeps['customProjectRepository'] => {
  const findAll = async () => {
    const categoriesByCollection = groupCollectionRecords(state.categories)
    const membershipsByCollection = groupCollectionRecords(state.memberships)
    return customCollections(state)
      .toSorted((left, right) => left.sortOrder - right.sortOrder)
      .map((collection) =>
        createCustomProject({
          collection,
          collectionCategories: (
            categoriesByCollection.get(collection.id) ?? []
          ).toSorted((left, right) => left.sortOrder - right.sortOrder),
          memberships: (
            membershipsByCollection.get(collection.id) ?? []
          ).toSorted((left, right) => left.sortOrder - right.sortOrder),
        }),
      )
  }
  return {
    findAll,
    findAllRaw: findAll,
    findById: async (id) =>
      (await findAll()).find((project) => project.collection.id === id) ?? null,
    findOrder: async () => (await findAll()).map(({ id }) => id),
    removeByIds: async (ids) => {
      removeCollections(state, new Set(ids))
    },
    restoreAllRaw: async (projects) => {
      replaceCollectionAggregates(
        state,
        'custom',
        projects.map(createCustomProject),
      )
    },
    saveAll: async (projects) => {
      replaceCollectionAggregates(
        state,
        'custom',
        projects.map(createCustomProject),
      )
    },
    saveOrder: async (order) => {
      const indexById = new Map<string, number>(
        order.map((id, index) => [String(id), index]),
      )
      state.collections = state.collections.map((collection) =>
        collection.definition.type === 'custom' && indexById.has(collection.id)
          ? { ...collection, sortOrder: indexById.get(collection.id) ?? 0 }
          : collection,
      )
    },
  }
}

const createParentCategoryRepository = (
  state: IndexedDbSavedTabsMutableState,
): SavedTabsUseCasesDeps['parentCategoryRepository'] => {
  const findAll = async () => {
    const collections = orderedDomainCollections(state)
    return state.groups
      .toSorted((left, right) => left.sortOrder - right.sortOrder)
      .map((group) =>
        createParentCategory({
          collections: collections.flatMap((collection) =>
            collection.groupId === group.id
              ? [
                  {
                    domain: collection.definition.domain,
                    id: collection.id,
                  },
                ]
              : [],
          ),
          id: group.id,
          name: group.name,
        }),
      )
  }

  // Persistence v2 has no category-local collection rank. Encode the
  // ParentCategory.collections order in the domain collection ranks while
  // retaining the existing rank values as stable slots.
  const syncDomainCollectionOrder = (
    categories: readonly ParentCategory[],
  ): void => {
    const currentCollections = orderedDomainCollections(state)
    const currentIds = new Set(currentCollections.map(({ id }) => id))
    const orderedIds: string[] = []
    const seenIds = new Set<string>()
    for (const category of categories) {
      for (const { id } of category.collections) {
        if (currentIds.has(id) && !seenIds.has(id)) {
          seenIds.add(id)
          orderedIds.push(id)
        }
      }
    }
    for (const { id } of currentCollections) {
      if (!seenIds.has(id)) {
        seenIds.add(id)
        orderedIds.push(id)
      }
    }

    const sortOrders = currentCollections.map(({ sortOrder }) => sortOrder)
    const nextSortOrderById = new Map(
      orderedIds.map((id, index) => [id, sortOrders[index]]),
    )
    const timestamp = Date.now()
    state.collections = state.collections.map((collection) => {
      if (collection.definition.type !== 'domain') {
        return collection
      }
      const nextSortOrder = nextSortOrderById.get(collection.id)
      if (
        nextSortOrder === undefined ||
        nextSortOrder === collection.sortOrder
      ) {
        return collection
      }
      return {
        ...collection,
        sortOrder: nextSortOrder,
        updatedAt: Math.max(timestamp, collection.updatedAt),
      }
    })
  }

  const saveAll = async (
    categories: readonly ParentCategory[],
  ): Promise<void> => {
    const normalizedCategories = normalizeParentCategories(categories)
    const now = Date.now()
    const currentById = new Map(state.groups.map((group) => [group.id, group]))
    state.groups = normalizedCategories.map((category, sortOrder) => {
      const current = currentById.get(category.id)
      return {
        createdAt: current?.createdAt ?? now,
        id: category.id,
        name: category.name,
        sortOrder,
        updatedAt: Math.max(now, current?.updatedAt ?? now),
      }
    })
    const groupIdByCollection = new Map<string, string>(
      normalizedCategories.flatMap((category) =>
        category.collections.map(
          ({ id }) => [String(id), String(category.id)] as const,
        ),
      ),
    )
    state.collections = state.collections.map((collection) => {
      if (collection.definition.type !== 'domain') {
        return collection
      }
      const groupId = groupIdByCollection.get(collection.id)
      const { groupId: _currentGroupId, ...collectionWithoutGroupId } =
        collection
      return {
        ...collectionWithoutGroupId,
        ...(groupId !== undefined ? { groupId } : {}),
        updatedAt: Math.max(now, collection.updatedAt),
      }
    })
    syncDomainCollectionOrder(normalizedCategories)
  }
  return {
    findAll,
    findById: async (id) =>
      (await findAll()).find((category) => category.id === id) ?? null,
    removeByIds: async (ids) => {
      const removed = new Set<string>(ids.map(String))
      await saveAll(
        (await findAll()).filter((category) => !removed.has(category.id)),
      )
    },
    saveAll,
  }
}

const createUrlRecordRepository = (
  state: IndexedDbSavedTabsMutableState,
): SavedTabsUseCasesDeps['urlRecordRepository'] => {
  const findAll = async () =>
    state.urls.map((url) =>
      createUrlRecord({
        ...(url.favIconUrl !== undefined ? { favIconUrl: url.favIconUrl } : {}),
        ...(url.isFavorite !== undefined ? { isFavorite: url.isFavorite } : {}),
        id: url.id,
        savedAt: url.lastSavedAt,
        title: url.title,
        url: url.url,
      }),
    )
  return {
    findAll,
    findById: async (id) =>
      (await findAll()).find((record) => record.id === id) ?? null,
    findAllRaw: async () => structuredClone(state.urls),
    removeByIds: async (ids) => {
      const removed = new Set<string>(ids.map(String))
      state.urls = state.urls.filter(({ id }) => !removed.has(id))
    },
    restoreAllRaw: async (records) => {
      state.urls = structuredClone(normalizePersistenceUrls(records))
    },
    saveAll: async (records) => {
      const normalizedRecords = normalizeUrlRecords(records)
      const existingById = new Map(state.urls.map((url) => [url.id, url]))
      state.urls = normalizedRecords.map((record): PersistenceV2Url => {
        const existing = existingById.get(record.id)
        const firstSavedAt = existing?.firstSavedAt ?? record.savedAt
        // 復元時の不変条件（firstSavedAt ≤ lastSavedAt）を保存側でも守る。
        // 既存の firstSavedAt より小さい savedAt が渡されても時刻関係が
        // 逆転した状態を保存せず、lastSavedAt を firstSavedAt まで補正する。
        const lastSavedAt = Math.max(firstSavedAt, record.savedAt)
        return {
          ...(record.favIconUrl ? { favIconUrl: record.favIconUrl } : {}),
          ...(record.isFavorite !== undefined
            ? { isFavorite: record.isFavorite }
            : {}),
          firstSavedAt,
          firstSavedAtProvenance: existing
            ? (existing.firstSavedAtProvenance ?? 'legacy-fallback')
            : 'exact',
          id: record.id,
          lastSavedAt,
          lastSavedAtProvenance:
            existing?.lastSavedAt === lastSavedAt
              ? (existing.lastSavedAtProvenance ?? 'legacy-fallback')
              : 'exact',
          normalizedUrl: existing?.normalizedUrl ?? record.url,
          title: record.title,
          updatedAt: record.savedAt,
          url: record.url,
        }
      })
    },
  }
}

const findCustomCollection = (
  state: IndexedDbSavedTabsMutableState,
  projectId: string,
): PersistenceV2Collection => {
  const project = customCollections(state).find(({ id }) => id === projectId)
  if (!project) {
    throw new Error(`Project with ID ${projectId} not found`)
  }
  return project
}

const updateCustomCollection = (
  state: IndexedDbSavedTabsMutableState,
  projectId: string,
  update: (project: PersistenceV2Collection) => PersistenceV2Collection,
): void => {
  findCustomCollection(state, projectId)
  state.collections = state.collections.map((collection) =>
    collection.id === projectId ? update(collection) : collection,
  )
}

const createCustomProjectsCommandService = (
  state: IndexedDbSavedTabsMutableState,
  deps: Pick<ExternalDeps, 'clock' | 'idGenerator'>,
): CustomProjectsCommandService => {
  const now = () => deps.clock.now()
  const touch = (projectId: string): void => {
    updateCustomCollection(state, projectId, (project) => ({
      ...project,
      updatedAt: Math.max(now(), project.updatedAt),
    }))
  }
  const removeUrlIds = (projectId: string, ids: ReadonlySet<string>): void => {
    state.memberships = state.memberships.filter(
      (membership) =>
        membership.collectionId !== projectId || !ids.has(membership.urlId),
    )
    touch(projectId)
  }
  const removeUnreferencedCandidateUrls = (
    candidateUrlIds: ReadonlySet<string>,
  ): void => {
    const referenced = new Set(state.memberships.map(({ urlId }) => urlId))
    state.urls = state.urls.filter(
      ({ id }) => !candidateUrlIds.has(id) || referenced.has(id),
    )
  }
  const findCategory = (projectId: string, name: string) =>
    categoriesFor(state, projectId).find((category) => category.name === name)
  const addCategory = (projectId: string, name: string) => {
    const existing = findCategory(projectId, name)
    if (existing) {
      return existing
    }
    const timestamp = now()
    const category: PersistenceV2CollectionCategory = {
      collectionId: projectId,
      createdAt: timestamp,
      id: deps.idGenerator.generate(),
      keywords: [],
      name,
      sortOrder: categoriesFor(state, projectId).length,
      updatedAt: timestamp,
    }
    state.categories.push(category)
    return category
  }
  const service: CustomProjectsCommandService = {
    addCategoryToProject: async (projectId, categoryName) => {
      addCategory(projectId, categoryName)
      touch(projectId)
    },
    addUrlToCustomProject: async (projectId, url, title, options) => {
      const timestamp = now()
      let record = state.urls.find((candidate) => candidate.url === url)
      if (!record) {
        record = {
          firstSavedAt: timestamp,
          firstSavedAtProvenance: 'exact',
          id: deps.idGenerator.generate(),
          lastSavedAt: timestamp,
          lastSavedAtProvenance: 'exact',
          normalizedUrl: url,
          title,
          updatedAt: timestamp,
          url,
        }
        state.urls.push(record)
      }
      if (
        !membershipsFor(state, projectId).some(
          ({ urlId }) => urlId === record.id,
        )
      ) {
        const category = options?.category
          ? addCategory(projectId, options.category)
          : undefined
        state.memberships.push({
          addedAt: timestamp,
          addedAtProvenance: 'exact',
          ...(category ? { categoryId: category.id } : {}),
          collectionId: projectId,
          ...(options?.notes ? { notes: options.notes } : {}),
          sortOrder: membershipsFor(state, projectId).length,
          updatedAt: timestamp,
          urlId: record.id,
        })
      }
      touch(projectId)
    },
    moveUrlBetweenCustomProjects: async (sourceId, targetId, url) => {
      const record = state.urls.find((candidate) => candidate.url === url)
      if (!record) {
        return
      }
      const source = state.memberships.find(
        (membership) =>
          membership.collectionId === sourceId &&
          membership.urlId === record.id,
      )
      removeUrlIds(sourceId, new Set([record.id]))
      if (
        !membershipsFor(state, targetId).some(
          ({ urlId }) => urlId === record.id,
        )
      ) {
        const timestamp = now()
        state.memberships.push({
          addedAt: timestamp,
          addedAtProvenance: 'exact',
          collectionId: targetId,
          ...(source?.notes ? { notes: source.notes } : {}),
          sortOrder: membershipsFor(state, targetId).length,
          updatedAt: timestamp,
          urlId: record.id,
        })
      }
      touch(targetId)
    },
    removeCategoryFromProject: async (projectId, categoryName) => {
      const category = findCategory(projectId, categoryName)
      if (!category) {
        return
      }
      state.categories = state.categories.filter(({ id }) => id !== category.id)
      state.memberships = state.memberships.map((membership) => {
        if (membership.categoryId !== category.id) {
          return membership
        }
        const next = {
          ...membership,
          updatedAt: Math.max(now(), membership.updatedAt),
        }
        Reflect.deleteProperty(next, 'categoryId')
        return next
      })
      touch(projectId)
    },
    removeUrlFromCustomProject: async (projectId, url) => {
      const record = state.urls.find((candidate) => candidate.url === url)
      if (!record) {
        return
      }
      const candidateUrlIds = new Set([record.id])
      removeUrlIds(projectId, candidateUrlIds)
      removeUnreferencedCandidateUrls(candidateUrlIds)
    },
    removeUrlIdsFromAllCustomProjects: async (urlIds) => {
      const ids = new Set(urlIds)
      state.memberships = state.memberships.filter(
        (membership) =>
          !ids.has(membership.urlId) ||
          state.collections.find(({ id }) => id === membership.collectionId)
            ?.definition.type !== 'custom',
      )
      removeUnreferencedCandidateUrls(ids)
    },
    removeUrlsFromAllCustomProjects: async (urls) => {
      const selected = new Set(urls)
      await service.removeUrlIdsFromAllCustomProjects(
        state.urls.filter(({ url }) => selected.has(url)).map(({ id }) => id),
      )
    },
    removeUrlsFromCustomProject: async (projectId, urls) => {
      const selected = new Set(urls)
      const candidateUrlIds = new Set(
        state.urls.filter(({ url }) => selected.has(url)).map(({ id }) => id),
      )
      removeUrlIds(projectId, candidateUrlIds)
      removeUnreferencedCandidateUrls(candidateUrlIds)
    },
    renameCategoryInProject: async (projectId, oldName, newName) => {
      const category = findCategory(projectId, oldName)
      if (!category) {
        return
      }
      state.categories = state.categories.map((candidate) =>
        candidate.id === category.id
          ? {
              ...candidate,
              name: newName,
              updatedAt: Math.max(now(), candidate.updatedAt),
            }
          : candidate,
      )
      touch(projectId)
    },
    reorderProjectUrls: async (
      projectId: string,
      urls:
        | readonly { readonly id?: string; readonly url: string }[]
        | undefined,
    ) => {
      const idsByUrl = new Map(state.urls.map(({ id, url }) => [url, id]))
      const order = new Map<string, number>(
        (urls ?? []).flatMap((url, index) => {
          const id = url.id ?? idsByUrl.get(url.url)
          return id ? [[id, index] as const] : []
        }),
      )
      state.memberships = state.memberships.map((membership) =>
        membership.collectionId === projectId && order.has(membership.urlId)
          ? {
              ...membership,
              sortOrder: order.get(membership.urlId) ?? 0,
              updatedAt: Math.max(now(), membership.updatedAt),
            }
          : membership,
      )
      touch(projectId)
    },
    setUrlCategory: async (projectId, url, categoryName) => {
      const record = state.urls.find((candidate) => candidate.url === url)
      if (!record) {
        return
      }
      const category = categoryName
        ? addCategory(projectId, categoryName)
        : undefined
      state.memberships = state.memberships.map((membership) => {
        if (
          membership.collectionId !== projectId ||
          membership.urlId !== record.id
        ) {
          return membership
        }
        const next = {
          ...membership,
          ...(category ? { categoryId: category.id } : {}),
          updatedAt: Math.max(now(), membership.updatedAt),
        }
        if (!category) {
          Reflect.deleteProperty(next, 'categoryId')
        }
        return next
      })
      touch(projectId)
    },
    updateCategoryOrder: async (projectId, newOrder) => {
      const order = new Map(newOrder.map((name, index) => [name, index]))
      state.categories = state.categories.map((category) =>
        category.collectionId === projectId && order.has(category.name)
          ? {
              ...category,
              sortOrder: order.get(category.name) ?? 0,
              updatedAt: Math.max(now(), category.updatedAt),
            }
          : category,
      )
      touch(projectId)
    },
    updateProjectKeywords: async (projectId, keywords) => {
      updateCustomCollection(state, projectId, (project) => ({
        ...project,
        definition: {
          projectKeywords: structuredClone(keywords),
          type: 'custom',
        },
        updatedAt: Math.max(now(), project.updatedAt),
      }))
    },
  }
  return service
}

export const createNativeSavedTabsPersistenceAdapters = (
  state: IndexedDbSavedTabsMutableState,
  external: ExternalDeps,
): SavedTabsUseCasesDeps => {
  const tabGroupRepository = createTabGroupRepository(state)
  const customProjectRepository = createCustomProjectRepository(state)
  const parentCategoryRepository = createParentCategoryRepository(state)
  const urlRecordRepository = createUrlRecordRepository(state)
  const now = () => external.clock.now()
  const saveDomainCategories = (
    domain: string,
    names: readonly string[],
    keywordsByName: ReadonlyMap<string, readonly string[]>,
  ): void => {
    const collection = domainCollections(state).find(
      (candidate) => candidate.definition.domain === domain,
    )
    if (!collection) {
      return
    }
    const currentByName = new Map(
      categoriesFor(state, collection.id).map((category) => [
        category.name,
        category,
      ]),
    )
    const timestamp = now()
    state.categories = [
      ...state.categories.filter(
        ({ collectionId }) => collectionId !== collection.id,
      ),
      ...names.map((name, sortOrder) => {
        const current = currentByName.get(name)
        return {
          collectionId: collection.id,
          createdAt: current?.createdAt ?? timestamp,
          id: current?.id ?? external.idGenerator.generate(),
          keywords: [...(keywordsByName.get(name) ?? current?.keywords ?? [])],
          name,
          sortOrder,
          updatedAt: Math.max(timestamp, current?.updatedAt ?? timestamp),
        }
      }),
    ]
  }
  return {
    ...external,
    setSavedUrlFavoritePort: {
      setFavorite: async ({ url, isFavorite }) => {
        const current = state.urls.find((record) => record.url === url)
        if (!current) {
          return false
        }
        if ((current.isFavorite ?? false) === isFavorite) {
          return true
        }
        state.urls = state.urls.map((record) =>
          record.id === current.id
            ? {
                ...record,
                isFavorite,
                updatedAt: Math.max(now(), record.updatedAt),
              }
            : record,
        )
        return true
      },
    },
    categoriesCommandService: {
      updateCollectionCategories: async (collection, categories) => {
        state.collections = state.collections.map((candidate) =>
          candidate.id === collection.id
            ? structuredClone(collection)
            : candidate,
        )
        state.categories = [
          ...state.categories.filter(
            ({ collectionId }) => collectionId !== collection.id,
          ),
          ...structuredClone(categories),
        ]
      },
    },
    categoryAssignmentPort: createNativeCategoryAssignmentPort(state, external),
    customProjectRepository,
    customProjectsCommandService: createCustomProjectsCommandService(
      state,
      external,
    ),
    domainCategoryMappingRepository: {
      findAll: async () =>
        domainCollections(state).flatMap((collection) =>
          collection.groupId
            ? [
                {
                  categoryId: collection.groupId,
                  domain: collection.definition.domain,
                },
              ]
            : [],
        ),
      saveAll: async (mappings) => {
        const groupIdByDomain = new Map(
          mappings.map(({ categoryId, domain }) => [domain, categoryId]),
        )
        state.collections = state.collections.map((collection) => {
          if (collection.definition.type !== 'domain') {
            return collection
          }
          const groupId = groupIdByDomain.get(collection.definition.domain)
          const { groupId: _currentGroupId, ...collectionWithoutGroupId } =
            collection
          return {
            ...collectionWithoutGroupId,
            ...(groupId !== undefined ? { groupId } : {}),
            updatedAt: Math.max(now(), collection.updatedAt),
          }
        })
      },
    },
    domainCategorySettingsRepository: {
      findAll: async () =>
        domainCollections(state).map((collection) => ({
          collection,
          collectionCategories: categoriesFor(state, collection.id),
        })),
      saveAll: async (settings) => {
        for (const setting of settings) {
          state.collections = state.collections.map((collection) =>
            collection.id === setting.collection.id
              ? structuredClone(setting.collection)
              : collection,
          )
          state.categories = [
            ...state.categories.filter(
              ({ collectionId }) => collectionId !== setting.collection.id,
            ),
            ...structuredClone(setting.collectionCategories),
          ]
        }
      },
    },
    parentCategoryRepository,
    removeSubCategoryFromTabGroupPort: {
      removeSubCategoryFromTabGroup: async (groupId, categoryName) => {
        const collection = domainCollections(state).find(
          ({ id }) => id === groupId,
        )
        const category = collection
          ? categoriesFor(state, collection.id).find(
              ({ name }) => name === categoryName,
            )
          : undefined
        if (category) {
          state.categories = state.categories.filter(
            ({ id }) => id !== category.id,
          )
          state.memberships = state.memberships.map((membership) => {
            if (membership.categoryId !== category.id) {
              return membership
            }
            const next = {
              ...membership,
              updatedAt: Math.max(now(), membership.updatedAt),
            }
            Reflect.deleteProperty(next, 'categoryId')
            return next
          })
        }
        return tabGroupRepository.findAll()
      },
    },
    savedTabsTabGroupReadPort: createNativeTabGroupReadPort(
      state,
      tabGroupRepository,
    ),
    setCategoryKeywordsPort: {
      setCategoryKeywords: async (groupId, categoryName, keywords) => {
        const collection = domainCollections(state).find(
          ({ id }) => id === groupId,
        )
        if (!collection) {
          return
        }
        const names = categoriesFor(state, collection.id).map(
          ({ name }) => name,
        )
        if (!names.includes(categoryName)) {
          names.push(categoryName)
        }
        saveDomainCategories(
          collection.definition.domain,
          names,
          new Map([[categoryName, keywords]]),
        )
        const categories = categoriesFor(state, collection.id)
        const urlsById = new Map(state.urls.map((url) => [url.id, url]))
        const timestamp = now()
        state.memberships = state.memberships.map((membership) => {
          if (membership.collectionId !== collection.id) {
            return membership
          }
          const url = urlsById.get(membership.urlId)
          const category = url
            ? findCategoryMatchingTitle(url.title, categories)
            : undefined
          if (!category || membership.categoryId === category.id) {
            return membership
          }
          return {
            ...membership,
            categoryId: category.id,
            updatedAt: Math.max(timestamp, membership.updatedAt),
          }
        })
      },
    },
    tabGroupRepository,
    urlRecordRepository,
  }
}

// Compare the persisted aggregate only. Resolved URL display data is
// separately owned and must neither participate in this comparison nor be written.
const categorySource = (
  group: Parameters<CategoryAssignmentPort['saveTabGroups']>[0][number],
) =>
  JSON.stringify([
    group.collection,
    group.collectionCategories,
    group.memberships,
  ])

const sameCategorySource = (
  left: Parameters<typeof categorySource>[0],
  right: Parameters<typeof categorySource>[0],
) => categorySource(left) === categorySource(right)

export const createNativeCategoryAssignmentPort = (
  state: IndexedDbSavedTabsMutableState,
  external: Pick<ExternalDeps, 'clock' | 'idGenerator'>,
): CategoryAssignmentPort => ({
  saveParentCategories: async (categories) => {
    await createParentCategoryRepository(state).saveAll(
      categories.map(createParentCategory),
    )
  },
  saveTabGroups: async (groups, expectedGroup) => {
    const repository = createTabGroupRepository(state)
    if (!expectedGroup) {
      await repository.saveAll(
        preserveCategoryProjectionMetadata(state, groups, external),
      )
      return
    }
    // Reload in the same revision-fenced session as the write. Never use
    // siblings supplied by a presentation snapshot to replace native data.
    const current = await repository.findAll()
    const id = expectedGroup.id
    const actual = current.find((group) => group.id === id)
    const requested = groups.find((group) => group.id === id)
    if (!actual || !requested || !sameCategorySource(actual, expectedGroup)) {
      throw new Error('Category edit conflict')
    }
    const [replacement] = preserveCategoryProjectionMetadata(
      state,
      [requested],
      external,
      true,
    )
    if (!replacement) {
      throw new Error('Missing category update')
    }
    await repository.saveAll(
      current.map((group) => (group.id === id ? replacement : group)),
    )
  },
})

const createNativeTabGroupReadPort = (
  state: IndexedDbSavedTabsMutableState,
  tabGroupRepository: SavedTabsQueryDeps['tabGroupRepository'],
): SavedTabsTabGroupReadPort => ({
  findAll: async () => {
    const groups = await tabGroupRepository.findAll()
    const urlsById = new Map(state.urls.map((url) => [url.id, url]))
    return groups.map((group) => {
      const categoriesById = new Map(
        group.collectionCategories.map((category) => [category.id, category]),
      )
      return {
        ...group,
        resolvedUrls: group.memberships.flatMap((membership) => {
          const url = urlsById.get(membership.urlId)
          if (!url) {
            return []
          }
          const category = membership.categoryId
            ? categoriesById.get(membership.categoryId)
            : undefined
          return [
            {
              ...(category ? { category: category.name } : {}),
              ...(url.favIconUrl ? { favIconUrl: url.favIconUrl } : {}),
              ...(url.isFavorite !== undefined
                ? { isFavorite: url.isFavorite }
                : {}),
              id: url.id,
              ...(membership.notes ? { notes: membership.notes } : {}),
              savedAt: url.lastSavedAt,
              title: url.title,
              url: url.url,
            },
          ]
        }),
      }
    })
  },
})

/** Query consumer receives only read methods; no write/notify/browser port is exposed. */
export const createNativeSavedTabsQueryAdapters = (
  state: IndexedDbSavedTabsMutableState,
  userSettingsRepository: SavedTabsQueryDeps['userSettingsRepository'],
): SavedTabsQueryDeps => {
  const groups = createTabGroupRepository(state)
  const projects = createCustomProjectRepository(state)
  const categories = createParentCategoryRepository(state)
  const urls = createUrlRecordRepository(state)
  return {
    tabGroupRepository: { findAll: groups.findAll },
    customProjectRepository: {
      findAll: projects.findAll,
      findOrder: projects.findOrder,
      ...(projects.findAllRaw ? { findAllRaw: projects.findAllRaw } : {}),
    },
    parentCategoryRepository: { findAll: categories.findAll },
    urlRecordRepository: {
      findAll: urls.findAll,
      ...(urls.findAllRaw ? { findAllRaw: urls.findAllRaw } : {}),
    },
    userSettingsRepository: { findAll: userSettingsRepository.findAll },
    savedTabsTabGroupReadPort: createNativeTabGroupReadPort(state, groups),
  }
}
