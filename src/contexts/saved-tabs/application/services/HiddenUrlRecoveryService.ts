import type { SavedTabsMutableState } from '@/contexts/saved-tabs/application/ports/BackgroundSavedTabsSessionPort'
import type {
  PersistenceV2Snapshot,
  PersistenceV2Url,
} from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { selectOrphanUrls } from '@/contexts/saved-tabs/domain/services/OrphanUrlSelector'
import { checkPersistenceIntegrity } from '@/contexts/saved-tabs/domain/services/PersistenceIntegrityChecker'
import { toHostname } from '@/utils/domain-normalize'

import {
  addToDomainCollection,
  addToProject,
  createProjectSelector,
  refreshLastSavedAt,
} from './BackgroundSavedTabsMutationsService'

/**
 * どの一覧にも表示されない保存済み URL を探す。
 *
 * #1273 の修正前の「元に戻す」は、削除後に保存した URL の所属をすべて外し、
 * URL の記録だけを残していた。整合性検査の `ORPHAN_URL` がこの状態を表す。
 */
export const findHiddenUrls = (
  snapshot: PersistenceV2Snapshot,
): readonly PersistenceV2Url[] =>
  selectOrphanUrls(snapshot, checkPersistenceIntegrity(snapshot))

/**
 * 隠れた URL のうち、利用者が確認した `ids` を一覧へ戻し、その件数を返す。
 *
 * 元の所属は残っていないため、新しく保存したときと同じ規則で置き場所を選ぶ。
 * 保存日時が古いままだと、戻した直後に自動削除されうる。そのため、期限切れ
 * タブの復元と同じく、最後の保存日時を復旧した時刻にする。
 */
export const relistHiddenUrls = (
  state: SavedTabsMutableState,
  ids: ReadonlySet<string>,
  options: {
    readonly idGenerator: () => string
    readonly timestamp: number
  },
): number => {
  const hidden = findHiddenUrls(state).filter(({ id }) => ids.has(id))
  if (hidden.length === 0) {
    return 0
  }
  const { timestamp } = options
  const relisted = new Map(
    hidden.map((url) => [url.id, refreshLastSavedAt(url, timestamp)]),
  )
  Object.assign(state, {
    urls: state.urls.map((url) => relisted.get(url.id) ?? url),
  })
  const selectProject = createProjectSelector(state, timestamp)
  for (const url of relisted.values()) {
    // ドメインのない URL は、空ドメインのサイトを作らずプロジェクトだけへ戻す (#1269)。
    if (toHostname(url.url) !== '') {
      addToDomainCollection(state, url, options)
    }
    addToProject(state, selectProject(url), url, timestamp)
  }
  return relisted.size
}
