import { getBackgroundSavedTabsDataPlane } from '@/app/composition/backgroundSavedTabsDataPlane'
import { isObjectLike } from '@/lib/browser/chrome-global'
import { sendRuntimeMessage } from '@/lib/browser/runtime'

type RemoveResponse = { error?: string; status?: string }

const isRemoveResponse = (value: unknown): value is RemoveResponse =>
  isObjectLike(value) &&
  (typeof Reflect.get(value, 'status') === 'string' ||
    typeof Reflect.get(value, 'error') === 'string')

const removeUrlFromStorage = async (url: string): Promise<void> => {
  const response = await sendRuntimeMessage({
    action: 'removeUrlFromStorage',
    url,
  })
  const typedResponse = isRemoveResponse(response) ? response : undefined
  if (typedResponse?.status !== 'removed') {
    throw new Error(typedResponse?.error || 'removeUrlFromStorage failed') // eslint-disable-line typescript/prefer-nullish-coalescing -- `||` needed: empty error string should show default message
  }
}

const removeUrlRecordsFromStorage = async (urlIds: string[]): Promise<void> => {
  const response = await sendRuntimeMessage({
    action: 'removeUrlRecordsFromStorage',
    urlIds,
  })
  const typedResponse = isRemoveResponse(response) ? response : undefined
  if (typedResponse?.status !== 'removed') {
    // eslint-disable-next-line typescript/prefer-nullish-coalescing -- `||` needed: empty error string should show default message
    const errMsg = typedResponse?.error || 'removeUrlRecordsFromStorage failed'
    throw new Error(errMsg)
  }
}

// Undo の元レコードはここだけで保持する。画面には復旧操作だけを渡す。
const prepareDeleteUndo = async (urls: readonly string[]) => {
  const plane = getBackgroundSavedTabsDataPlane()
  const snapshot = await plane.readUndoSnapshot()
  return async () => plane.restoreDeletedUrls(snapshot, urls)
}

/**
 * 「開いたら保存一覧から削除する」設定で、開けた URL を削除する。
 * 保護するお気に入りと、開いている間に消えた URL は数えない。
 */
const removeOpenedRecords = async (
  urlIds: readonly string[],
  { protectFavorite }: { readonly protectFavorite: boolean },
) => {
  const plane = getBackgroundSavedTabsDataPlane()
  const snapshot = await plane.readUndoSnapshot()
  const openedIds = new Set(urlIds)
  const targets = snapshot.savedTabs.urls.filter(
    ({ id, isFavorite }) =>
      openedIds.has(id) && !(protectFavorite && isFavorite === true),
  )
  if (targets.length === 0) {
    return null
  }
  await removeUrlRecordsFromStorage(targets.map(({ id }) => id))
  return {
    count: targets.length,
    undo: async () =>
      plane.restoreDeletedUrls(
        snapshot,
        targets.map(({ url }) => url),
      ),
  }
}

export {
  prepareDeleteUndo,
  removeOpenedRecords,
  removeUrlFromStorage,
  removeUrlRecordsFromStorage,
}
