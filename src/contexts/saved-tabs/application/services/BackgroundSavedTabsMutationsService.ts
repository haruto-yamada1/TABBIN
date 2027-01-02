import type { BackgroundSavedTabInput } from '@/contexts/saved-tabs/application/ports/BackgroundSavedTabsDataPlanePort'
import type { SavedTabsMutableState } from '@/contexts/saved-tabs/application/ports/BackgroundSavedTabsSessionPort'
import type {
  PersistenceV2Collection,
  PersistenceV2CollectionMembership,
  PersistenceV2Snapshot,
  PersistenceV2Url,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { PERSISTENCE_V2_ORDERING_POLICY } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { retainDomainCollections } from '@/contexts/saved-tabs/domain/services/DomainCollectionRetentionPolicy'
import {
  includesKeyword,
  projectMatches,
} from '@/contexts/saved-tabs/domain/services/ProjectKeywordMatchingPolicy'
import { createUrlIdentityKey } from '@/contexts/saved-tabs/domain/services/UrlIdentityPolicy'
import { toHostname } from '@/utils/domain-normalize'

export const validUrlIdentityKey = (rawUrl: string): string | null => {
  try {
    return createUrlIdentityKey(rawUrl)
  } catch {
    return null
  }
}

const collectionMemberships = (
  snapshot: PersistenceV2Snapshot,
  collectionId: string,
): readonly PersistenceV2CollectionMembership[] =>
  snapshot.memberships.filter(
    (membership) => membership.collectionId === collectionId,
  )

export const removeSelectedUrls = (
  state: SavedTabsMutableState,
  selectedIds: ReadonlySet<string>,
): number => {
  const removedIds = new Set(
    state.urls.filter((url) => selectedIds.has(url.id)).map(({ id }) => id),
  )
  if (removedIds.size === 0) {
    return 0
  }
  const affectedCollectionIds = new Set<string>()
  const memberships = state.memberships.filter(({ collectionId, urlId }) => {
    if (!removedIds.has(urlId)) {
      return true
    }
    affectedCollectionIds.add(collectionId)
    return false
  })
  Object.assign(state, {
    memberships,
    urls: state.urls.filter(({ id }) => !removedIds.has(id)),
  })
  Object.assign(state, {
    collections: retainDomainCollections(state, affectedCollectionIds),
  })
  return removedIds.size
}

const nextSortOrder = (
  values: readonly { readonly sortOrder: number }[],
): number =>
  Math.max(
    -PERSISTENCE_V2_ORDERING_POLICY.initialGap,
    ...values.map(({ sortOrder }) => sortOrder),
  ) + PERSISTENCE_V2_ORDERING_POLICY.initialGap

export const ensureUncategorizedCollection = (
  state: SavedTabsMutableState,
  timestamp: number,
): PersistenceV2Collection => {
  const existing = state.collections.find(
    ({ id }) => id === 'custom-uncategorized',
  )
  if (existing) {
    return existing
  }
  const collection: PersistenceV2Collection = {
    createdAt: timestamp,
    definition: {
      projectKeywords: {
        domainKeywords: [],
        titleKeywords: [],
        urlKeywords: [],
      },
      type: 'custom',
    },
    id: 'custom-uncategorized',
    name: '未分類',
    sortOrder: nextSortOrder(
      state.collections.filter(
        ({ definition }) => definition.type === 'custom',
      ),
    ),
    updatedAt: timestamp,
  }
  state.collections.push(collection)
  return collection
}

type PlacementOptions = {
  readonly idGenerator: () => string
  readonly timestamp: number
}

type SaveTabsContext = PlacementOptions & {
  readonly preserveExistingTitle: boolean
}

/** 時計が戻っても、保存日時と更新時刻を前の値より過去にしない (#1310)。 */
export const refreshLastSavedAt = (
  url: PersistenceV2Url,
  timestamp: number,
): PersistenceV2Url => ({
  ...url,
  lastSavedAt: Math.max(timestamp, url.lastSavedAt),
  lastSavedAtProvenance:
    timestamp >= url.lastSavedAt
      ? 'exact'
      : (url.lastSavedAtProvenance ?? 'legacy-fallback'),
  updatedAt: Math.max(timestamp, url.updatedAt),
})

const ensureUrl = (
  state: SavedTabsMutableState,
  input: Required<BackgroundSavedTabInput>,
  options: SaveTabsContext,
): PersistenceV2Url => {
  const { idGenerator, preserveExistingTitle, timestamp } = options
  const normalizedUrl = validUrlIdentityKey(input.url)
  if (normalizedUrl === null || normalizedUrl === '') {
    throw new TypeError('A valid normalized URL is required.')
  }
  const existing = state.urls.find((url) => url.normalizedUrl === normalizedUrl)
  if (existing) {
    const updated: PersistenceV2Url = {
      ...refreshLastSavedAt(existing, timestamp),
      title: preserveExistingTitle
        ? existing.title
        : input.title || existing.title,
      url: normalizedUrl,
    }
    Object.assign(state, {
      urls: state.urls.map((url) => (url.id === existing.id ? updated : url)),
    })
    return updated
  }
  const created: PersistenceV2Url = {
    firstSavedAt: timestamp,
    firstSavedAtProvenance: 'exact',
    id: idGenerator(),
    lastSavedAt: timestamp,
    lastSavedAtProvenance: 'exact',
    normalizedUrl,
    title: input.title,
    updatedAt: timestamp,
    url: normalizedUrl,
  }
  state.urls.push(created)
  return created
}

const ensureDomainCollection = (
  state: SavedTabsMutableState,
  domain: string,
  idGenerator: () => string,
  timestamp: number,
): PersistenceV2Collection => {
  const existing = state.collections.find(
    (collection) =>
      collection.definition.type === 'domain' &&
      collection.definition.domain === domain,
  )
  if (existing) {
    return existing
  }
  const collection: PersistenceV2Collection = {
    createdAt: timestamp,
    definition: { domain, type: 'domain' },
    id: idGenerator(),
    name: domain,
    sortOrder: nextSortOrder(
      state.collections.filter(
        ({ definition }) => definition.type === 'domain',
      ),
    ),
    updatedAt: timestamp,
  }
  state.collections.push(collection)
  return collection
}

const upsertMembership = (
  state: SavedTabsMutableState,
  collection: PersistenceV2Collection,
  url: PersistenceV2Url,
  options: { readonly categoryId?: string; readonly timestamp: number },
): void => {
  const { categoryId, timestamp } = options
  const current = state.memberships.find(
    (membership) =>
      membership.collectionId === collection.id && membership.urlId === url.id,
  )
  if (current) {
    if (collection.definition.type === 'custom') {
      // A re-save is a new membership event, even when its manual metadata survives.
      Object.assign(state, {
        memberships: state.memberships.map((membership) =>
          membership === current
            ? {
                ...membership,
                addedAt: timestamp,
                addedAtProvenance: 'exact',
                updatedAt: Math.max(timestamp, membership.updatedAt),
              }
            : membership,
        ),
      })
      return
    }
    if (
      categoryId !== undefined &&
      categoryId !== '' &&
      current.categoryId !== categoryId
    ) {
      Object.assign(state, {
        memberships: state.memberships.map((membership) =>
          membership === current
            ? {
                ...membership,
                categoryId,
                updatedAt: Math.max(timestamp, membership.updatedAt),
              }
            : membership,
        ),
      })
    }
    return
  }
  state.memberships.push({
    addedAt: timestamp,
    addedAtProvenance: 'exact',
    ...(categoryId !== undefined && categoryId !== '' ? { categoryId } : {}),
    collectionId: collection.id,
    sortOrder: nextSortOrder(collectionMemberships(state, collection.id)),
    updatedAt: timestamp,
    urlId: url.id,
  })
}

/** サイトへ所属させる。子カテゴリはキーワードで選ぶ。 */
export const addToDomainCollection = (
  state: SavedTabsMutableState,
  url: PersistenceV2Url,
  { idGenerator, timestamp }: PlacementOptions,
): void => {
  const domainCollection = ensureDomainCollection(
    state,
    toHostname(url.url),
    idGenerator,
    timestamp,
  )
  const category = state.categories
    .filter(({ collectionId }) => collectionId === domainCollection.id)
    .toSorted(
      (left, right) =>
        left.sortOrder - right.sortOrder || left.id.localeCompare(right.id),
    )
    .find(({ keywords }) => includesKeyword(url.title, keywords))
  upsertMembership(state, domainCollection, url, {
    ...(category ? { categoryId: category.id } : {}),
    timestamp,
  })
}

/** キーワードに合うプロジェクトを選ぶ関数を返す。なければ未分類を選ぶ。 */
export const createProjectSelector = (
  state: SavedTabsMutableState,
  timestamp: number,
): ((url: PersistenceV2Url) => PersistenceV2Collection) => {
  const uncategorized = ensureUncategorizedCollection(state, timestamp)
  const customCollections = state.collections
    .filter(
      (collection) =>
        collection.definition.type === 'custom' &&
        collection.id !== uncategorized.id,
    )
    .toSorted(
      (left, right) =>
        left.sortOrder - right.sortOrder || left.id.localeCompare(right.id),
    )
  return (url) =>
    customCollections.find((collection) =>
      projectMatches(collection, url.title, url.url, toHostname(url.url)),
    ) ?? uncategorized
}

export const addToProject = (
  state: SavedTabsMutableState,
  project: PersistenceV2Collection,
  url: PersistenceV2Url,
  timestamp: number,
): void => {
  upsertMembership(state, project, url, { timestamp })
  Object.assign(state, {
    collections: state.collections.map((collection) =>
      collection.id === project.id
        ? {
            ...collection,
            updatedAt: Math.max(timestamp, collection.updatedAt),
          }
        : collection,
    ),
  })
}

type SaveTabsOutcome = {
  readonly savedUrls: string[]
  /** 既存 URL のうち、保存先が変わらず記録を更新した件数 (issue #923)。 */
  readonly resavedRefreshedCount: number
  /** 既存 URL のうち、保存先プロジェクトが変わった件数 (issue #923)。 */
  readonly resavedMovedCount: number
}

export const saveTabs = (
  state: SavedTabsMutableState,
  tabs: readonly BackgroundSavedTabInput[],
  options: SaveTabsContext,
): SaveTabsOutcome => {
  const { timestamp } = options
  const uniqueTabs = new Map<string, Required<BackgroundSavedTabInput>>()
  for (const tab of tabs) {
    const url = validUrlIdentityKey(tab.url ?? '')
    // ドメインのない URL を保存すると、空ドメインのコレクションができる (#1269)。
    if (url !== null && toHostname(url) !== '') {
      uniqueTabs.set(url, { title: tab.title ?? '', url })
    }
  }
  if (uniqueTabs.size === 0) {
    return { resavedMovedCount: 0, resavedRefreshedCount: 0, savedUrls: [] }
  }
  const existingUrlIdentities = new Set(
    state.urls.map(({ normalizedUrl }) => normalizedUrl),
  )
  let resavedRefreshedCount = 0
  let resavedMovedCount = 0
  const selectProject = createProjectSelector(state, timestamp)

  for (const input of uniqueTabs.values()) {
    const isExisting = existingUrlIdentities.has(input.url)
    const url = ensureUrl(state, input, options)
    addToDomainCollection(state, url, options)

    // 再保存時の保存先変化を判定するため、付け替え前のプロジェクトを控える。
    const previousProjectId = isExisting
      ? state.memberships.find(({ collectionId, urlId }) => {
          if (urlId !== url.id) {
            return false
          }
          const collection = state.collections.find(
            ({ id }) => id === collectionId,
          )
          return collection?.definition.type === 'custom'
        })?.collectionId
      : undefined
    const project = selectProject(url)
    Object.assign(state, {
      memberships: state.memberships.filter(({ collectionId, urlId }) => {
        const collection = state.collections.find(
          ({ id }) => id === collectionId,
        )
        // 同じ保存先の手動分類、メモ、並び順を保持する。
        return (
          urlId !== url.id ||
          collectionId === project.id ||
          collection?.definition.type !== 'custom'
        )
      }),
    })
    addToProject(state, project, url, timestamp)
    if (isExisting) {
      if (previousProjectId === project.id) {
        resavedRefreshedCount += 1
      } else {
        resavedMovedCount += 1
      }
    }
  }
  return {
    resavedMovedCount,
    resavedRefreshedCount,
    savedUrls: [...uniqueTabs.keys()],
  }
}
