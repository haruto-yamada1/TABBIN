import type {
  PersistenceV2CollectionMembership,
  PersistenceV2InvariantCode,
  PersistenceV2Snapshot,
  PersistenceV2Url,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'

import {
  checkPersistenceIntegrity,
  groupBy,
  hasBlockingPersistenceIntegrityIssues,
} from './PersistenceIntegrityChecker'
import type { StorageIntegrityReport } from './PersistenceIntegrityChecker'

const compareIds = (
  left: { readonly id: string },
  right: { readonly id: string },
): number => {
  if (left.id === right.id) {
    return 0
  }
  return left.id < right.id ? -1 : 1
}

/**
 * 更新の古い順に重ね、項目ごとに最も新しい値を残す。
 *
 * 2件ずつまとめると、途中の結果の `updatedAt` と各項目の由来がずれ、3件以上で
 * 古い値が残る。必ずまとめる前の記録を一度に渡すこと。
 */
const overlayByUpdatedAt = <
  Record extends PersistenceV2Url | PersistenceV2CollectionMembership,
>(
  first: Record,
  rest: readonly Record[],
) => {
  const byUpdatedAt = [first, ...rest].toSorted(
    (left, right) => left.updatedAt - right.updatedAt,
  )
  return {
    byUpdatedAt,
    newest: byUpdatedAt.reduce(
      (merged, record) => Object.assign(merged, record),
      { ...first },
    ),
  }
}

/**
 * 同じ URL の記録を1件にまとめる。日時は両端を、お気に入りは有効な方を残す。
 * `first` は最初に保存された記録で、その ID と最初の保存日時を引き継ぐ。
 */
const mergeUrls = (
  first: PersistenceV2Url,
  rest: readonly PersistenceV2Url[],
): PersistenceV2Url => {
  const { byUpdatedAt, newest } = overlayByUpdatedAt(first, rest)
  const latest = rest.reduce(
    (current, url) => (url.lastSavedAt > current.lastSavedAt ? url : current),
    first,
  )
  const { firstSavedAtProvenance: _first, ...withoutFirst } = newest
  const { lastSavedAtProvenance: _last, ...merged } = withoutFirst
  return {
    ...merged,
    ...(byUpdatedAt.some(({ isFavorite }) => isFavorite === true)
      ? { isFavorite: true }
      : {}),
    firstSavedAt: first.firstSavedAt,
    ...(first.firstSavedAtProvenance
      ? { firstSavedAtProvenance: first.firstSavedAtProvenance }
      : {}),
    id: first.id,
    lastSavedAt: latest.lastSavedAt,
    ...(latest.lastSavedAtProvenance
      ? { lastSavedAtProvenance: latest.lastSavedAtProvenance }
      : {}),
    title: byUpdatedAt.findLast(({ title }) => title !== '')?.title ?? '',
  }
}

/** 同じコレクションへの所属をまとめる。メモは内容が違えばすべて残す。 */
const mergeMemberships = (
  first: PersistenceV2CollectionMembership,
  rest: readonly PersistenceV2CollectionMembership[],
): PersistenceV2CollectionMembership => {
  const { byUpdatedAt, newest } = overlayByUpdatedAt(first, rest)
  const earliest = rest.reduce(
    (current, membership) =>
      membership.addedAt < current.addedAt ? membership : current,
    first,
  )
  const { addedAtProvenance: _provenance, ...merged } = newest
  const notes = [...new Set(byUpdatedAt.map((membership) => membership.notes))]
    .filter(Boolean)
    .join('\n\n')
  return {
    ...merged,
    addedAt: earliest.addedAt,
    ...(earliest.addedAtProvenance
      ? { addedAtProvenance: earliest.addedAtProvenance }
      : {}),
    ...(notes === '' ? {} : { notes }),
  }
}

/** 重複していない記録は、そのまま残す。 */
const mergeGroups = <Record>(
  groups: ReadonlyMap<string, readonly [Record, ...Record[]]>,
  merge: (first: Record, rest: readonly Record[]) => Record,
): Record[] =>
  [...groups.values()].map(([first, ...rest]) =>
    rest.length > 0 ? merge(first, rest) : first,
  )

const mergeDuplicateUrls = (
  snapshot: PersistenceV2Snapshot,
): PersistenceV2Snapshot => {
  // 残す ID が読み出し順に左右されないよう、最初に保存した記録、ID の順で選ぶ。
  const urlsByIdentity = groupBy(
    snapshot.urls.toSorted(
      (left, right) =>
        left.firstSavedAt - right.firstSavedAt || compareIds(left, right),
    ),
    ({ normalizedUrl }) => normalizedUrl,
  )
  const survivorIdById = new Map(
    [...urlsByIdentity.values()].flatMap((urls) =>
      urls.map(({ id }) => [id, urls[0].id] as const),
    ),
  )
  const membershipsByKey = groupBy(
    snapshot.memberships.map((membership) => ({
      ...membership,
      urlId: survivorIdById.get(membership.urlId) ?? membership.urlId,
    })),
    ({ collectionId, urlId }) => JSON.stringify([collectionId, urlId]),
  )
  return {
    ...snapshot,
    memberships: mergeGroups(membershipsByKey, mergeMemberships),
    urls: mergeGroups(urlsByIdentity, mergeUrls),
  }
}

const raiseUpdatedAt = <
  Value extends { readonly createdAt: number; readonly updatedAt: number },
>(
  record: Value,
): Value =>
  record.createdAt > record.updatedAt
    ? { ...record, updatedAt: record.createdAt }
    : record

const raiseLastSavedAt = (url: PersistenceV2Url): PersistenceV2Url => {
  if (url.firstSavedAt <= url.lastSavedAt) {
    return url
  }
  const { lastSavedAtProvenance: _replaced, ...rest } = url
  return {
    ...rest,
    lastSavedAt: url.firstSavedAt,
    ...(url.firstSavedAtProvenance
      ? { lastSavedAtProvenance: url.firstSavedAtProvenance }
      : {}),
  }
}

/**
 * 前後が逆転した日時を、遅い方の時刻へそろえる (#1310)。
 *
 * どちらの時刻が誤りかは記録から判別できない。早い方へそろえると、保存した
 * URL が古いものとみなされ、自動削除の対象になりうるため、遅い方を採る。
 */
const alignTimestamps = (
  snapshot: PersistenceV2Snapshot,
): PersistenceV2Snapshot => ({
  categories: snapshot.categories.map(raiseUpdatedAt),
  collections: snapshot.collections.map(raiseUpdatedAt),
  groups: snapshot.groups.map(raiseUpdatedAt),
  memberships: snapshot.memberships.map((membership) =>
    membership.addedAt > membership.updatedAt
      ? { ...membership, updatedAt: membership.addedAt }
      : membership,
  ),
  urls: snapshot.urls.map(raiseLastSavedAt),
})

/**
 * 利用者の操作で修復できる不整合と、その直し方。上から順に適用する。
 *
 * 保存した URL を失わずに直せるものだけを登録する。別の不整合に対応するときは
 * ここに1行足せば、復旧画面・控えの書き出し・再検査をそのまま使える。
 */
const REPAIR_STEPS: readonly {
  readonly code: PersistenceV2InvariantCode
  readonly repair: (snapshot: PersistenceV2Snapshot) => PersistenceV2Snapshot
}[] = [
  // 重複の統合は日時を比べて残す値を選ぶため、先に日時を直す。
  { code: 'INVALID_TIMESTAMP_RELATION', repair: alignTimestamps },
  { code: 'DUPLICATE_NORMALIZED_URL', repair: mergeDuplicateUrls },
]

const repairableCodes: ReadonlySet<PersistenceV2InvariantCode> = new Set(
  REPAIR_STEPS.map(({ code }) => code),
)

/** 読み込みを妨げる問題がすべて修復対象のときだけ true。 */
export const canRepairPersistenceSnapshot = (
  report: StorageIntegrityReport,
): boolean => {
  const blocking = report.issues.filter(({ severity }) => severity === 'error')
  return (
    blocking.length > 0 &&
    blocking.every(({ code }) => repairableCodes.has(code))
  )
}

/**
 * 読み込めなくなった snapshot を修復する。入力は変更しない。
 *
 * 読み込みを妨げる問題がなければ、入力をそのまま返す。修復後に同じ検査を通らない場合は、中途半端な結果を返さず `undefined` を返す。
 */
export const repairPersistenceSnapshot = (
  snapshot: PersistenceV2Snapshot,
): PersistenceV2Snapshot | undefined => {
  const report = checkPersistenceIntegrity(snapshot)
  if (!hasBlockingPersistenceIntegrityIssues(report)) {
    return snapshot
  }
  if (!canRepairPersistenceSnapshot(report)) {
    return undefined
  }
  const foundCodes = new Set(report.issues.map(({ code }) => code))
  const repaired = REPAIR_STEPS.filter(({ code }) =>
    foundCodes.has(code),
  ).reduce((current, { repair }) => repair(current), snapshot)
  return hasBlockingPersistenceIntegrityIssues(
    checkPersistenceIntegrity(repaired),
  )
    ? undefined
    : repaired
}
