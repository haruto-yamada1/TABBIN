import type { PersistenceV2Snapshot } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'

import type { StorageIntegrityReport } from './PersistenceIntegrityChecker'

/** 検査結果から、どこにも所属しない URL を取り出す。 */
export const selectOrphanUrls = (
  snapshot: PersistenceV2Snapshot,
  { issues }: StorageIntegrityReport,
): readonly PersistenceV2Snapshot['urls'][number][] => {
  const orphanIds = new Set(
    issues.flatMap((issue) =>
      issue.code === 'ORPHAN_URL' ? [issue.urlId] : [],
    ),
  )
  return orphanIds.size === 0
    ? []
    : snapshot.urls.filter(({ id }) => orphanIds.has(id))
}
