/**
 * Background 通知の配線モジュール。
 * NotificationPort の Chrome adapter を生成し、従来の
 * showNotification(title, message) の呼び出し形で提供する。
 */
import { createChromeNotificationPort } from '@/contexts/extension-runtime/infrastructure/chrome/ChromeNotificationPort'

const notificationPort = createChromeNotificationPort()

/** 通知を表示する。失敗しても呼び出し側の処理は継続する。 */
export const showNotification = async (
  title: string,
  message: string,
): Promise<void> => notificationPort.show({ message, title })
