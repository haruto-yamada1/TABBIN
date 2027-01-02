import type {
  SavedTabsAnalyticsRecord,
  SavedTabsInsightRecord,
} from '@/contexts/saved-tabs/application/ports/BackgroundSavedTabsDataPlanePort'
import type {
  PersistenceV2CollectionMembership,
  PersistenceV2Snapshot,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { toHostname } from '@/utils/domain-normalize'

const unique = (values: readonly string[]): string[] => [...new Set(values)]

/** 空文字・未設定のIDは未解決として、IDから対象を引く。 */
const resolveByOptionalId = <Value>(
  map: ReadonlyMap<string, Value>,
  id: string | undefined,
): Value | undefined =>
  id !== undefined && id !== '' ? map.get(id) : undefined

export const buildInsightRecords = (
  snapshot: PersistenceV2Snapshot,
): SavedTabsInsightRecord[] => {
  const collections = new Map(
    snapshot.collections.map((collection) => [collection.id, collection]),
  )
  const categories = new Map(
    snapshot.categories.map((category) => [category.id, category]),
  )
  const groups = new Map(snapshot.groups.map((group) => [group.id, group]))
  const membershipsByUrl = new Map<
    string,
    PersistenceV2CollectionMembership[]
  >()
  for (const membership of snapshot.memberships) {
    const memberships = membershipsByUrl.get(membership.urlId) ?? []
    memberships.push(membership)
    membershipsByUrl.set(membership.urlId, memberships)
  }

  return snapshot.urls
    .map((url): SavedTabsInsightRecord => {
      const memberships = membershipsByUrl.get(url.id) ?? []
      const domainMemberships = memberships.filter(
        ({ collectionId }) =>
          collections.get(collectionId)?.definition.type === 'domain',
      )
      const customMemberships = memberships.filter(
        ({ collectionId }) =>
          collections.get(collectionId)?.definition.type === 'custom',
      )
      return {
        domain: toHostname(url.url),
        id: url.id,
        parentCategories: unique(
          domainMemberships.flatMap(({ collectionId }) => {
            const groupId = collections.get(collectionId)?.groupId
            const group = resolveByOptionalId(groups, groupId)
            return group ? [group.name] : []
          }),
        ),
        projectCategories: unique(
          customMemberships.flatMap(({ categoryId }) => {
            const category = resolveByOptionalId(categories, categoryId)
            return category ? [category.name] : []
          }),
        ),
        savedAt: url.lastSavedAt,
        savedInProjects: unique(
          customMemberships.flatMap(({ collectionId }) => {
            const collection = collections.get(collectionId)
            return collection ? [collection.name] : []
          }),
        ),
        savedInTabGroups: unique(
          domainMemberships.flatMap(({ collectionId }) => {
            const collection = collections.get(collectionId)
            return collection?.definition.type === 'domain'
              ? [collection.definition.domain]
              : []
          }),
        ),
        subCategories: unique(
          domainMemberships.flatMap(({ categoryId }) => {
            const category = resolveByOptionalId(categories, categoryId)
            return category ? [category.name] : []
          }),
        ),
        title: url.title,
        url: url.url,
      }
    })
    .toSorted((left, right) => right.savedAt - left.savedAt)
}

/** 集計の行は自分の分類しか持たないので、絞り込み用の所属を別に添える。 */
const buildUrlClassifications = (snapshot: PersistenceV2Snapshot) =>
  new Map(
    buildInsightRecords(snapshot).map(
      ({
        id,
        parentCategories,
        projectCategories,
        savedInProjects,
        subCategories,
      }) => [
        id,
        {
          urlClassification: {
            parentCategories,
            projectCategories,
            savedInProjects,
            subCategories,
          },
        },
      ],
    ),
  )

export const buildAnalyticsRecords = (
  snapshot: PersistenceV2Snapshot,
): SavedTabsAnalyticsRecord[] => {
  const collections = new Map(
    snapshot.collections.map((collection) => [collection.id, collection]),
  )
  const categories = new Map(
    snapshot.categories.map((category) => [category.id, category]),
  )
  const groups = new Map(snapshot.groups.map((group) => [group.id, group]))
  const urls = new Map(snapshot.urls.map((url) => [url.id, url]))
  const urlClassifications = buildUrlClassifications(snapshot)
  const urlMetrics = snapshot.urls.flatMap(
    (url): SavedTabsAnalyticsRecord[] => {
      const base = {
        domain: toHostname(url.url),
        parentCategories: [],
        projectCategories: [],
        savedInProjects: [],
        savedInTabGroups: [],
        subCategories: [],
        title: url.title,
        url: url.url,
        ...urlClassifications.get(url.id),
      }
      return [
        {
          ...base,
          eventId: `${url.id}:first-saved`,
          id: url.id,
          metric: 'first-saved',
          savedAt: url.firstSavedAt,
          timestampAccuracy: url.firstSavedAtProvenance ?? 'legacy-fallback',
        },
        {
          ...base,
          eventId: `${url.id}:last-saved`,
          id: url.id,
          metric: 'last-saved',
          savedAt: url.lastSavedAt,
          timestampAccuracy: url.lastSavedAtProvenance ?? 'legacy-fallback',
        },
      ]
    },
  )
  const membershipEvents = snapshot.memberships.flatMap(
    (membership): SavedTabsAnalyticsRecord[] => {
      const collection = collections.get(membership.collectionId)
      const url = urls.get(membership.urlId)
      if (!collection || !url) {
        return []
      }
      const category = resolveByOptionalId(categories, membership.categoryId)
      const group = resolveByOptionalId(groups, collection.groupId)
      const isDomain = collection.definition.type === 'domain'
      return [
        {
          collectionType: collection.definition.type,
          domain: toHostname(url.url),
          eventId: `${collection.id}:${url.id}`,
          id: url.id,
          metric: 'membership-added',
          parentCategories: isDomain && group ? [group.name] : [],
          projectCategories: !isDomain && category ? [category.name] : [],
          savedAt: membership.addedAt,
          savedInProjects: isDomain ? [] : [collection.name],
          savedInTabGroups: isDomain ? [collection.definition.domain] : [],
          subCategories: isDomain && category ? [category.name] : [],
          timestampAccuracy: membership.addedAtProvenance ?? 'legacy-fallback',
          title: url.title,
          url: url.url,
          ...urlClassifications.get(url.id),
        },
      ]
    },
  )
  return [...urlMetrics, ...membershipEvents].toSorted(
    (left, right) =>
      left.savedAt - right.savedAt || left.eventId.localeCompare(right.eventId),
  )
}
