/** drag情報の有効期間。時計は呼び出し境界から注入する。 */
export const DRAG_INFO_TIMEOUT_MS = 10_000

export const isDragTimestampCurrent = (
  timestamp: number,
  now: number,
): boolean => {
  const elapsed = now - timestamp
  return elapsed >= 0 && elapsed < DRAG_INFO_TIMEOUT_MS
}

type DragIdentity = {
  readonly url: string
  readonly dragId?: string | undefined
  readonly sourceTabId?: number | undefined
  readonly urlRecordId?: string | undefined
}

/** 旧message形式は許容するが、dragIdなしで削除を許可しない。 */
export const matchesDragIdentity = (
  drag: DragIdentity,
  request: DragIdentity,
): boolean =>
  Boolean(request.dragId) &&
  drag.dragId === request.dragId &&
  drag.url === request.url &&
  (drag.sourceTabId === undefined ||
    drag.sourceTabId === request.sourceTabId) &&
  (request.urlRecordId === undefined ||
    drag.urlRecordId === request.urlRecordId)
