import { toast } from 'sonner'

import type {
  NotificationMessage,
  NotificationPort,
} from '@/contexts/saved-tabs/infrastructure/browser/NotificationPort'

/**
 * `sonner` の `toast` を `NotificationPort` interface に適合させる adapter。
 *
 * `info` / `success` / `error` の 3 種を `toast.info` / `toast.success` /
 * `toast.error` に対応付ける。`action` を含む場合は `action` ボタンを
 * 通知に紐付ける。Undo 復元など、画面側の利用者が
 * 任意で渡せる構造を維持する。
 *
 * `sonner` が見つからない / toast が利用できない環境では
 * `console.warn` にフォールバックする。port 仕様は「失敗を throw しない」
 * 方針のため、UI 通知の失敗で 実行済みの操作が落ちないようにする。
 */
export type SonnerNotificationAdapterDeps = {
  /**
   * テストや差し替えで `toast` 自体をモックしたい場合に注入する。
   * 未指定なら `sonner` から `toast` を直接 import したものを使う。
   */
  readonly toastOverride?: Partial<
    Pick<typeof toast, 'info' | 'success' | 'error'>
  >
}

const resolveToast = (
  override?: SonnerNotificationAdapterDeps['toastOverride'],
) => override ?? toast

const isPromiseLike = (value: unknown): value is Promise<unknown> =>
  typeof value === 'object' &&
  value !== null &&
  typeof Reflect.get(value, 'then') === 'function' &&
  typeof Reflect.get(value, 'catch') === 'function'

const toSonnerAction = (
  action: NotificationMessage['action'],
): { label: string; onClick: () => void } | undefined => {
  if (!action) {
    return undefined
  }
  return {
    label: action.label,
    onClick: () => {
      // port 仕様: 失敗時挙動は port 実装側の責務。void Promise を fire-and-forget。
      // 同期 throw は `try / catch` で吸収し、reject / async throw は `.catch` で吸収する。
      try {
        const result = action.onClick()
        if (isPromiseLike(result)) {
          void result.catch(() => {
            console.error('Notification action failed')
          })
        }
      } catch {
        console.error('Notification action failed')
      }
    },
  }
}

const fallback = (level: 'info' | 'success' | 'error') => {
  if (level === 'error') {
    console.error('Notification unavailable')
  } else {
    console.warn('Notification unavailable')
  }
}

/**
 * `sonner.toast` を利用する `NotificationPort` 実装を生成する。
 *
 * `toast` が `undefined`（テストで意図的に取り除いたケースなど）の場合は
 * `console.warn` / `console.error` にフォールバックする。
 */
export const createSonnerNotificationAdapter = (
  deps: SonnerNotificationAdapterDeps = {},
) => {
  const notify =
    (level: 'info' | 'success' | 'error') => (input: NotificationMessage) => {
      try {
        const show = resolveToast(deps.toastOverride)[level]
        if (!show) {
          fallback(level)
          return
        }
        const action = toSonnerAction(input.action)
        if (action) {
          show(input.message, { action })
          return
        }
        show(input.message)
      } catch {
        fallback(level)
      }
    }
  const port: NotificationPort = {
    error: notify('error'),
    info: notify('info'),
    success: notify('success'),
  }
  return port
}
