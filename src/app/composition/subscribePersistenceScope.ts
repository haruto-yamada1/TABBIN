import type { PersistenceChangeScope } from '@/contexts/saved-tabs/application/ports/PersistenceChangePort'
import { createBroadcastChannelPersistenceChangeAdapter } from '@/contexts/saved-tabs/infrastructure/browser/BroadcastChannelPersistenceChangeAdapter'

/** 指定した範囲の保存と画面への再フォーカスを、読み直しの契機として通知する。 */
export const subscribePersistenceScope = (
  scope: PersistenceChangeScope,
  reload: () => void,
): (() => void) => {
  window.addEventListener('focus', reload)
  let unsubscribe: (() => void) | undefined
  try {
    unsubscribe = createBroadcastChannelPersistenceChangeAdapter().subscribe(
      ({ scopes }) => {
        if (scopes.includes(scope)) {
          reload()
        }
      },
    )
  } catch {
    // 通信経路が使えないブラウザでも再フォーカス時に再同期する。
  }
  return () => {
    window.removeEventListener('focus', reload)
    unsubscribe?.()
  }
}
