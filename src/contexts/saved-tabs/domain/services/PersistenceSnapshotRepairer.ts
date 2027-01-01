import type {
  PersistenceV2CollectionMembership,
  PersistenceV2InvariantCode,
  PersistenceV2Snapshot,
  PersistenceV2Url,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'

import {
  checkPersistenceIntegrity,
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
 * 同じ URL の記録を1件にまとめる。日時は両端を、お気に入りは有効な方を残す。
 * `first` は先に保存された記録で、その ID と最初の保存日時を引き継ぐ。
 */
const mergeUrls = (
  first: PersistenceV2Url,
  second: PersistenceV2Url,
): PersistenceV2Url => {
  const [older, newer] =
    first.updatedAt <= second.updatedAt ? [first, second] : [second, first]
  const latest = first.lastSavedAt >= second.lastSavedAt ? first : second
  const { firstSavedAtProvenance: _first, ...withoutFirst } = {
    ...older,
    ...newer,
  }
  const { lastSavedAtProvenance: _last, ...merged } = withoutFirst
  return {
    ...merged,
    ...(first.isFavorite === true || second.isFavorite === true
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
    title: newer.title || older.title,
  }
}

/** 同じコレクションへの所属をまとめる。メモは内容が違えば両方残す。 */
const mergeMemberships = (
  first: PersistenceV2CollectionMembership,
  second: PersistenceV2CollectionMembership,
): PersistenceV2CollectionMembership => {
  const [older, newer] =
    first.updatedAt <= second.updatedAt ? [first, second] : [second, first]
  const earliest = first.addedAt <= second.addedAt ? first : second
  const { addedAtProvenance: _provenance, ...merged } = { ...older, ...newer }
  const notes = [...new Set([older.notes ?? '', newer.notes ?? ''])]
    .filter(Boolean)
    .join('\n\n')
  const categoryId = [newer.categoryId, older.categoryId].find(Boolean)
  return {
    ...merged,
    addedAt: earliest.addedAt,
    ...(earliest.addedAtProvenance
      ? { addedAtProvenance: earliest.addedAtProvenance }
      : {}),
    ...(categoryId === undefined ? {} : { categoryId }),
    ...(notes === '' ? {} : { notes }),
  }
}

const mergeDuplicateUrls = (
  snapshot: PersistenceV2Snapshot,
): PersistenceV2Snapshot => {
  const survivorByIdentity = new Map<string, PersistenceV2Url>()
  const survivorIdById = new Map<string, string>()
  // 残す ID が読み出し順に左右されないよう、最初に保存した記録、ID の順で選ぶ。
  for (const url of snapshot.urls.toSorted(
    (left, right) =>
      left.firstSavedAt - right.firstSavedAt || compareIds(left, right),
  )) {
    const survivor = survivorByIdentity.get(url.normalizedUrl)
    survivorByIdentity.set(
      url.normalizedUrl,
      survivor ? mergeUrls(survivor, url) : url,
    )
    survivorIdById.set(url.id, survivor?.id ?? url.id)
  }
  const membershipByKey = new Map<string, PersistenceV2CollectionMembership>()
  for (const membership of snapshot.memberships) {
    const urlId = survivorIdById.get(membership.urlId) ?? membership.urlId
    const key = JSON.stringify([membership.collectionId, urlId])
    const remapped = { ...membership, urlId }
    const existing = membershipByKey.get(key)
    membershipByKey.set(
      key,
      existing ? mergeMemberships(existing, remapped) : remapped,
    )
  }
  return {
    ...snapshot,
    memberships: [...membershipByKey.values()],
    urls: [...survivorByIdentity.values()],
  }
}

/**
 * 利用者の操作で修復できる不整合と、その直し方。上から順に適用する。
 *
 * 保存した URL を失わずに直せるものだけを登録する。別の不整合に対応するときは
 * ここに1行足せば、復旧画面・控えの書き出し・再検査をそのまま使える。
 */
const REPAIR_STEPS: readonly {
  readonly code: PersistenceV2InvariantCode
  readonly repair: (snapshot: PersistenceV2Snapshot) => PersistenceV2Snapshot
}[] = [{ code: 'DUPLICATE_NORMALIZED_URL', repair: mergeDuplicateUrls }]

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
