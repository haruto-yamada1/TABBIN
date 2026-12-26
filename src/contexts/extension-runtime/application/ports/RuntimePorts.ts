/**
 * Extension Runtime の application 境界に置く Port 群。
 *
 * Chrome 固有 API（alarms / notifications / runtime messaging）と実時計への
 * アクセスはこの interface の背後に隠し、infrastructure の Chrome adapter
 * だけが実装する。application / domain は `chrome.*` の型にも API にも
 * 依存しないため、ブラウザなしで handler と dispatcher を検証できる。
 */

/** アラームの最小 DTO。Chrome の Alarm 型は境界の外へ出さない。 */
export type AlarmInfo = {
  readonly scheduledTime: number
}

/**
 * `chrome.alarms` 相当の Port。再登録は同名 create の置換に委ねる。
 * `get` は Chrome の callback 契約をそのまま写す。既存の message 応答が
 * callback の同期呼び出しに依存しているため、Promise 化で応答順序を
 * 変えないことを境界の契約とする。
 */
export type AlarmPort = {
  readonly clear: (name: string) => Promise<boolean>
  readonly create: (
    name: string,
    options:
      | { readonly delayInMinutes: number; readonly periodInMinutes?: number }
      | {
          readonly delayInMinutes?: number
          readonly periodInMinutes: number
        },
  ) => Promise<void>
  readonly get: (
    name: string,
    callback: (alarm: AlarmInfo | undefined) => void,
  ) => void
}

/** `chrome.notifications` 相当の Port。失敗の扱いは adapter が決める。 */
export type NotificationPort = {
  readonly show: (input: {
    readonly message: string
    readonly title: string
  }) => Promise<void>
}

/** 実時計の Port。時刻依存の判断は domain policy へ注入して検証する。 */
export type ClockPort = {
  readonly now: () => number
}

/** メッセージ送信者の最小 DTO。tab の識別子だけを application へ渡す。 */
export type RuntimeMessageSender = {
  readonly tab?: {
    readonly id?: number | undefined
    readonly windowId?: number | undefined
  }
}

/** sendResponse の最小契約。応答値は typed response をそのまま渡す。 */
export type RuntimeSendResponse = (response: unknown) => void

/** runtime.onMessage リスナーの最小契約。true は非同期応答の継続を示す。 */
export type RuntimeMessageListener = (
  message: unknown,
  sender: RuntimeMessageSender,
  sendResponse: RuntimeSendResponse,
) => boolean

/** ストリーム用 Port の最小契約。Chrome の Port 型は境界の外へ出さない。 */
export type RuntimeStreamPort = {
  readonly disconnect: () => void
  readonly name: string
  readonly onDisconnect: {
    readonly addListener: (listener: () => void) => void
  }
  readonly onMessage: {
    readonly addListener: (listener: (message: unknown) => void) => void
  }
  readonly postMessage: (message: unknown) => void
  readonly sender: unknown
}

/** runtime.onConnect リスナーの最小契約。 */
export type RuntimeConnectListener = (port: RuntimeStreamPort) => void

/**
 * `chrome.runtime` messaging 相当の Port。
 * sender 検証そのものは wiring 側が注入する検証関数が行い、本 Port は
 * リスナー登録と runtime ID の提供だけを担う（trust boundary を弱めない）。
 */
export type MessagingPort = {
  readonly onConnectAddListener: (listener: RuntimeConnectListener) => void
  readonly onMessageAddListener: (listener: RuntimeMessageListener) => void
  readonly runtimeId: string
}
