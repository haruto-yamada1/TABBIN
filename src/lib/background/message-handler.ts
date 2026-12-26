/**
 * メッセージハンドラーの互換 re-export。
 * 実処理は Extension Runtime Context の用途別 handler と dispatcher へ
 * 移行し、配線は composition（`@/app/composition/backgroundMessageListener`）
 * が担う。本ファイルは既存の import パスを維持するためだけに残す。
 */
export { setupMessageListener } from '@/app/composition/backgroundMessageListener'
