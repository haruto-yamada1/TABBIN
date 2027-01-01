import type { ExpiredUrlRecoveryDto } from '@/contexts/saved-tabs/application/dto/ExpiredUrlRecoveryDto'
import type {
  BackgroundSavedTabInput,
  BackgroundSavedTabsDataPlane,
  HiddenSavedUrl,
} from '@/contexts/saved-tabs/application/ports/BackgroundSavedTabsDataPlanePort'
import type { NativeSession } from '@/contexts/saved-tabs/application/ports/BackgroundSavedTabsSessionPort'
import type { PersistenceVersionedSavedTabsSnapshot } from '@/contexts/saved-tabs/application/ports/PersistenceV2SnapshotReaderPort'
import {
  buildAnalyticsRecords,
  buildInsightRecords,
} from '@/contexts/saved-tabs/application/queries/buildBackgroundSavedTabsProjectionQuery'
import type { ExpiredUrlRecoveryRecord } from '@/contexts/saved-tabs/domain/entities/ExpiredUrlRecovery'
import {
  mergeDeletedRecords,
  selectDeletedRecords,
} from '@/contexts/saved-tabs/domain/services/DeletionUndoMerger'
import {
  discardExpiredUrls,
  expireSavedUrls,
  isRecoverableExpiredUrl,
  getRecoverableExpiredUrls,
  restoreExpiredUrls,
} from '@/contexts/saved-tabs/domain/services/ExpiredUrlRecoveryService'
import type { ExpiredUrlRecoveryState } from '@/contexts/saved-tabs/domain/services/ExpiredUrlRecoveryService'
import { BACKUP_RESOURCE_LIMITS } from '@/lib/persistence/backupResourcePolicy'

import {
  ensureUncategorizedCollection,
  removeSelectedUrls,
  saveTabs,
  validUrlIdentityKey,
} from './BackgroundSavedTabsMutationsService'
import { findHiddenUrls, relistHiddenUrls } from './HiddenUrlRecoveryService'

export type CreateBackgroundSavedTabsIndexedDbDataPlaneOptions = {
  readonly hasAnySavedUrl?: (urls: ReadonlySet<string>) => Promise<boolean>
  /** 保存一覧全体を読まずに、隠れた URL の有無だけを調べる。 */
  readonly hasHiddenUrl?: () => Promise<boolean>
  readonly idGenerator: () => string
  readonly now: () => number
  readonly readExpiredUrls: () => Promise<readonly ExpiredUrlRecoveryRecord[]>
  readonly readSnapshot: () => Promise<PersistenceVersionedSavedTabsSnapshot>
  readonly session: NativeSession
  /** 画面が保存一覧を読んだときに見つかった、隠れた URL を待つ。 */
  readonly waitForHiddenUrls?: () => Promise<readonly HiddenSavedUrl[]>
}

const toExpiredUrlRecoveryDto = (
  record: ExpiredUrlRecoveryRecord,
): ExpiredUrlRecoveryDto => ({
  expiredAt: record.expiredAt,
  id: record.id,
  memberships: record.memberships.map(({ category, collection }) => ({
    ...(category ? { categoryName: category.name } : {}),
    collectionName: collection.name,
  })),
  recoverUntil: record.recoverUntil,
  title: record.url.title,
  url: record.url.url,
})

const restoreArchivedUrls = (
  state: ExpiredUrlRecoveryState,
  ids: readonly string[],
  timestamp: number,
  idGenerator: () => string,
): number => {
  const outcome = restoreExpiredUrls(state, new Set(ids), {
    generateId: idGenerator,
    getFallbackCollection: (next) => {
      const fallback = ensureUncategorizedCollection(next, timestamp)
      if (fallback.definition.type !== 'custom') {
        throw new Error('The Custom uncategorized collection ID is occupied.')
      }
      return fallback
    },
    maxNoteBytes: BACKUP_RESOURCE_LIMITS.maxNotesBytes,
    now: timestamp,
  })
  Object.assign(state, outcome.state)
  return outcome.result
}

export const createBackgroundSavedTabsIndexedDbDataPlane = ({
  hasAnySavedUrl,
  hasHiddenUrl,
  idGenerator,
  now,
  readExpiredUrls,
  readSnapshot,
  session,
  waitForHiddenUrls,
}: CreateBackgroundSavedTabsIndexedDbDataPlaneOptions): BackgroundSavedTabsDataPlane => ({
  discardExpiredUrls: async (ids) =>
    session.runWithExpiredUrls((state) => {
      const outcome = discardExpiredUrls(state.expiredUrls, new Set(ids), now())
      Object.assign(state, { expiredUrls: outcome.expiredUrls })
      return outcome.removedCount
    }),
  listExpiredUrls: async () => {
    const records = await readExpiredUrls()
    const currentTime = now()
    return records
      .filter((record) => isRecoverableExpiredUrl(record, currentTime))
      .toSorted(
        (left, right) =>
          right.expiredAt - left.expiredAt || left.id.localeCompare(right.id),
      )
      .map(toExpiredUrlRecoveryDto)
  },
  listHiddenUrls: async ({ waitForPageRead } = { waitForPageRead: false }) => {
    const toDto = ({ id, title, url }: HiddenSavedUrl) => ({ id, title, url })
    if (waitForPageRead && waitForHiddenUrls) {
      return (await waitForHiddenUrls()).map(toDto)
    }
    if (hasHiddenUrl && !(await hasHiddenUrl())) {
      return []
    }
    return findHiddenUrls((await readSnapshot()).savedTabs).map(toDto)
  },
  relistHiddenUrls: async (ids) =>
    session.run((state) =>
      relistHiddenUrls(state, new Set(ids), {
        idGenerator,
        timestamp: now(),
      }),
    ),
  purgeExpiredUrls: async () => {
    const records = await readExpiredUrls()
    const currentTime = now()
    if (
      records.some((record) => !isRecoverableExpiredUrl(record, currentTime))
    ) {
      await session.runWithExpiredUrls((state) => {
        Object.assign(state, {
          expiredUrls: getRecoverableExpiredUrls(state.expiredUrls, now()),
        })
      })
    }
  },
  readAnalyticsRecords: async () =>
    buildAnalyticsRecords((await readSnapshot()).savedTabs),
  readInsightRecords: async () =>
    buildInsightRecords((await readSnapshot()).savedTabs),
  readUndoSnapshot: readSnapshot,
  removeExpiredUrls: async (
    cutoffTime,
    currentTime,
    options = { protectFavoriteFromAutoRemoval: true },
  ) =>
    session.runWithExpiredUrls(async (state) => {
      if (options.isPolicyCurrent && !(await options.isPolicyCurrent())) {
        return { removedCount: 0, sourceCount: 0 }
      }
      const outcome = expireSavedUrls(state, {
        cutoff: cutoffTime,
        generateId: idGenerator,
        now: currentTime,
        protectFavorite: options.protectFavoriteFromAutoRemoval,
      })
      Object.assign(state, outcome.state)
      return outcome.result
    }),
  removeOpenUrls: async (getOpenUrls, { protectFavorite }) => {
    if (hasAnySavedUrl && !(await hasAnySavedUrl(getOpenUrls()))) {
      return 0
    }
    const withdrawn = new Error('Open tab removal was withdrawn.')
    try {
      return await session.runGuarded(
        (state) => {
          // Tabs may navigate or close while the index and snapshot are read.
          const urls = getOpenUrls()
          const selected = new Set<string>()
          for (const record of state.urls) {
            if (
              urls.has(record.url) &&
              !(protectFavorite && record.isFavorite === true)
            ) {
              selected.add(record.id)
            }
          }
          return removeSelectedUrls(state, selected)
        },
        () => {
          // Turning the setting off empties the set while the write is queued.
          if (getOpenUrls().size === 0) {
            throw withdrawn
          }
        },
      )
    } catch (error) {
      if (error === withdrawn) {
        return 0
      }
      throw error
    }
  },
  removeUrl: async (url, urlRecordId, options = {}) => {
    const identity = validUrlIdentityKey(url)
    if (identity === null || identity === '') {
      return 0
    }
    return session.run((state) => {
      const matches = state.urls.filter(
        (record) =>
          record.url === identity &&
          (urlRecordId === undefined || record.id === urlRecordId),
      )
      const target = matches.length === 1 ? matches[0] : undefined
      if (
        target &&
        options.protectFavorite === true &&
        target.isFavorite === true
      ) {
        return 0
      }
      return target ? removeSelectedUrls(state, new Set([target.id])) : 0
    })
  },
  removeUrlIds: async (urlIds) =>
    session.run((state) => removeSelectedUrls(state, new Set(urlIds))),
  restoreExpiredUrls: async (ids) =>
    session.runWithExpiredUrls((state) =>
      restoreArchivedUrls(state, ids, now(), idGenerator),
    ),
  restoreExpiredUrlsWithUndo: async (ids) =>
    session.runUndoableWithExpiredUrls(
      (state, cutoff) => restoreArchivedUrls(state, ids, cutoff, idGenerator),
      now,
    ),
  restoreDeletedUrls: async ({ savedTabs }, urls) =>
    session.run((state) => {
      Object.assign(
        state,
        mergeDeletedRecords(
          state,
          selectDeletedRecords(savedTabs, { urls }),
          new Set(state.groups.map(({ id }) => id)),
        ),
      )
    }),
  restoreUndoSnapshot: async (snapshot) =>
    session.run((state) => {
      Object.assign(state, {
        categories: [...structuredClone(snapshot.savedTabs.categories)],
        collections: [...structuredClone(snapshot.savedTabs.collections)],
        groups: [...structuredClone(snapshot.savedTabs.groups)],
        memberships: [...structuredClone(snapshot.savedTabs.memberships)],
        urls: [...structuredClone(snapshot.savedTabs.urls)],
      })
    }),
  saveTabs: async (tabs, options = {}) =>
    session.run((state) => {
      if (options.preserveExisting === true) {
        const existingIdentities = new Set(
          state.urls.map(({ normalizedUrl }) => normalizedUrl),
        )
        const distinctTabs = new Map<string, BackgroundSavedTabInput>()
        for (const tab of tabs) {
          const identity = validUrlIdentityKey(tab.url ?? '')
          if (identity !== null && identity !== '') {
            distinctTabs.set(identity, tab)
          }
        }
        const freshTabs = [...distinctTabs]
          .filter(([identity]) => !existingIdentities.has(identity))
          .map(([, tab]) => tab)
        const outcome = saveTabs(state, freshTabs, {
          idGenerator,
          preserveExistingTitle: false,
          timestamp: now(),
        })
        return {
          existingCount: distinctTabs.size - freshTabs.length,
          savedCount: outcome.savedUrls.length,
        }
      }
      const outcome = saveTabs(state, tabs, {
        idGenerator,
        preserveExistingTitle: options.preserveExistingTitle === true,
        timestamp: now(),
      })
      return {
        resavedMovedCount: outcome.resavedMovedCount,
        resavedRefreshedCount: outcome.resavedRefreshedCount,
        savedUrls: outcome.savedUrls,
      }
    }),
  updateTabTimestamps: async (timestamp) =>
    session.run((state) => {
      const domainCollectionIds = new Set(
        state.collections
          .filter(({ definition }) => definition.type === 'domain')
          .map(({ id }) => id),
      )
      const urlIds = new Set(
        state.memberships
          .filter(({ collectionId }) => domainCollectionIds.has(collectionId))
          .map(({ urlId }) => urlId),
      )
      if (urlIds.size === 0) {
        return { success: false }
      }
      Object.assign(state, {
        urls: state.urls.map((url) =>
          urlIds.has(url.id)
            ? {
                ...url,
                // 過去の時刻も指定できるが、最初の保存より前にはしない (#1310)。
                lastSavedAt: Math.max(timestamp, url.firstSavedAt),
                lastSavedAtProvenance: 'exact',
                updatedAt: timestamp,
              }
            : url,
        ),
      })
      return { success: true }
    }),
})
