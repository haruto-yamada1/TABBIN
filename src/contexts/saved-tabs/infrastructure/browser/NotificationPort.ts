/** 画面に表示するメッセージと操作。Application の結果や OS 通知とは分離する。 */
export type NotificationAction = {
  readonly label: string
  /**
   * ユーザーが通知の action をクリックしたときに呼ばれる副作用。
   * 失敗時の挙動は port 実装側の責務（toast を消す、エラートーストを出す等）。
   */
  readonly onClick: () => void | Promise<void>
}

export type NotificationMessage = {
  readonly message: string
  readonly action?: NotificationAction
}

/**
 * 通知 port の最小インターフェース。
 *
 * 失敗通知は `error`、ユーザー操作の結果通知は `info` / `success` として
 * 分ける。port 実装が `success` を `info` に丸めても問題ないが、info を
 * success に昇格させないこと（呼び出し側の意図が変わる）。
 */
export type NotificationPort = {
  info: (input: NotificationMessage) => void
  success: (input: NotificationMessage) => void
  error: (input: NotificationMessage) => void
}
