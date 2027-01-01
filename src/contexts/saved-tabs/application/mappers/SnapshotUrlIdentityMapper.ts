import type { SavedTabsUrlRecordDto } from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDto'
import type { SavedTabsUrlRecordRawSnapshotDto } from '@/contexts/saved-tabs/application/dto/SavedTabsUrlRecordRawSnapshotDto'
import type { CollectionProjectionDto } from '@/contexts/saved-tabs/domain/dto/CollectionProjectionDto'
import { createUrlRecordId } from '@/contexts/saved-tabs/domain/value-objects/UrlRecordId'
import type { UrlRecordId } from '@/contexts/saved-tabs/domain/value-objects/UrlRecordId'

type CurrentUrlIdentity = {
  readonly id: string
  readonly normalizedUrl?: string
  readonly url: string
}

/**
 * snapshot の URL ID を、いま保存されている同じ URL の ID へ対応付ける。
 *
 * 削除した URL を保存し直すと、同じ URL に新しい ID が付く。ID だけで
 * 復元すると同じ URL が2件になり、保存一覧全体が読めなくなる (#1268)。
 */
export const mapSnapshotUrlIds = (
  snapshot: readonly SavedTabsUrlRecordDto[],
  snapshotRaw: readonly SavedTabsUrlRecordRawSnapshotDto[],
  current: readonly CurrentUrlIdentity[],
): ReadonlyMap<string, UrlRecordId> => {
  const snapshotRawById = new Map(
    snapshotRaw.map((record) => [record.id, record]),
  )
  const currentIdByUrl = new Map(
    current.map((record) => [record.normalizedUrl ?? record.url, record.id]),
  )
  return new Map(
    snapshot.map((record) => [
      record.id,
      createUrlRecordId(
        currentIdByUrl.get(
          snapshotRawById.get(record.id)?.normalizedUrl ?? record.url,
        ) ?? record.id,
      ),
    ]),
  )
}

export const remapCollectionUrlIds = <
  Collection extends CollectionProjectionDto,
>(
  collections: readonly Collection[],
  urlIdMap: ReadonlyMap<string, UrlRecordId>,
): Collection[] =>
  collections.map((collection) => ({
    ...collection,
    memberships: collection.memberships.map((membership) => ({
      ...membership,
      urlId: urlIdMap.get(membership.urlId) ?? membership.urlId,
    })),
  }))
