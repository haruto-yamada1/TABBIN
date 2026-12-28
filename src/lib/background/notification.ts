/**
 * 通知表示の互換 re-export。
 * 実装は Extension Runtime の NotificationPort の Chrome adapter へ移行し、
 * 配線は composition（`@/app/composition/backgroundNotification`）が担う。
 */
export { showNotification } from '@/app/composition/backgroundNotification'
