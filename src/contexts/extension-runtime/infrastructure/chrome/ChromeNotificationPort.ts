/**
 * NotificationPort の Chrome adapter。
 * `chrome.notifications` へのアクセスはこのファイルだけが行う。
 * 通知失敗は呼び出し側の保存処理を失敗させないため、ここで握り潰して
 * ログへ残す（従来の showNotification と同じ契約・同じログ出力）。
 */
import type { NotificationPort } from '@/contexts/extension-runtime/application/ports/RuntimePorts'

/** Chrome notifications を使う NotificationPort を生成する。 */
export const createChromeNotificationPort = (): NotificationPort => ({
  show: async ({ message, title }) => {
    try {
      const iconUrl = chrome.runtime.getURL('icon/128.png')
      console.log('通知アイコンURL:', iconUrl)
      await chrome.notifications.create({
        iconUrl,
        message,
        title,
        type: 'basic',
      })
    } catch (notificationError) {
      console.error('通知表示エラー:', notificationError)
    }
  },
})
