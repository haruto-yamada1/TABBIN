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

export { prepareDeleteUndo, removeUrlFromStorage, removeUrlRecordsFromStorage }
