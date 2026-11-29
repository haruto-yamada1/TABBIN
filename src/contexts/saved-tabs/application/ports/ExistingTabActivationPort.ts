/**
 * 既に開いているタブの観測と活性化を抽象化する port (issue #1044)。
 *
 * 既存の `OpenSavedTabsPort` は read-only な観測契約のため変更せず、
 * 「既存タブへ移動する」副作用はこちらに分離する。application 層は
 * `chrome.*` / `browser.*` を直接呼ばず、本 port 経由でのみ既存タブを
 * 活性化する。
 *
 * adapter は incognito タブと URL を取得できないタブを候補から除外する。
 * 一致判定そのものは domain の `ExistingTabSelectionPolicy` が
 * exact-url-v1 で行う。
 */
export type OpenTabActivationCandidate = {
  readonly id: number
  readonly windowId: number
  readonly url: string
  readonly active: boolean
  readonly isCurrentWindow: boolean
  /** `chrome.tabs.Tab.lastAccessed`。取得できない環境では undefined。 */
  readonly lastAccessed?: number
}

export type ExistingTabActivationPort = {
  /**
   * 現在開いている通常タブの候補を返す。失敗時は例外を投げ、
   * 呼び出し側は新規タブ作成へフォールバックする。
   */
  readonly listOpenTabs: () => Promise<readonly OpenTabActivationCandidate[]>
  /**
   * 指定タブを活性化する。活性化の直前にタブを再取得し、URL が
   * `expectedUrl` と exact-url-v1 で一致しない場合（移動済み・消失・
   * incognito 化）は何もせず `false` を返す。別ウィンドウのタブは
   * そのウィンドウもフォーカスする。
   */
  readonly activateTab: (input: {
    readonly tabId: number
    readonly windowId: number
    readonly expectedUrl: string
  }) => Promise<boolean>
}
