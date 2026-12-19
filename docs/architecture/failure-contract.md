# Context の失敗・再試行契約（#1206 先行設計）

既存の例外型・Result・DTO は維持し、adapter で技術固有の失敗を正規化し、
Application で業務上の意味を表現する。Presentation / Runtime が翻訳と表示を担う。
全 Context を共通例外クラスへ強制的に移行しない。

## Saved Tabs の先行実装

`application/errors/classifySavedTabsFailure.ts` は既存の例外を安全な
分類へ射影する。各 code / reason の網羅性は Record 型で検査する。

| 分類            | 例                               | 再試行                             |
| --------------- | -------------------------------- | ---------------------------------- |
| invalid-input   | 不正 URL / proposal              | 入力修正後                         |
| invariant       | 不正 aggregate / integrity error | 状態確認・復旧後に判断             |
| not-found       | 削除済み URL / target            | 最新状態の取得後                   |
| conflict        | stale preview / Undo conflict    | 再取得・再計画後                   |
| unavailable     | storage recovery / tab limit     | 原因解消後                         |
| permission      | ブラウザー権限不足               | 権限解消後                         |
| rejected        | NO_CHANGES                       | 同じ要求は再試行しない             |
| partial-success | URL open 後の保存更新失敗        | 実行済み効果を照合し、未実行分のみ |
| unknown         | 未分類例外 / commit failure      | 実行結果と状態を照合してから判断   |

`after-resolution` は原因解消後の再判断であり、自動 retry の許可ではない。
`reconcile-first` は副作用の実行済み状態を照合するまで replay を禁止する。
`never` は同じ要求をそのまま繰り返さない。
cancelled は例外分類ではなく、既存の OpenedUrlsDto.cancelledUrls 等で扱う。

## 境界と互換性

- BrowserOpenError / IndexedDB の正規化と既存コードを維持する。
- partial success の opened / failed / cancelled URL は既存 DTO に保持する。
  安全な分類には URL、message、cause を含めない。
- Saved Tabs の open handler は分類に応じて既存の翻訳キーを選ぶ。
  既存の通知文言、Undo、wire format、永続化 schema は変更しない。
- cause は診断用に限定し、生の URL、prompt、backup、SDK response を
  通知やログ、runtime response へ転送しない。
- 未信頼の runtime message は既存 schema で検証し、例外の code を
  任意 object から読み取って信頼しない。
- OS 通知を業務要件とする場合は UI toast と別の port とする。

## 後続移行

#1204 の command/session 契約と整合し、#1196、#1198、#1199 の
各 Context で入力不正・権限・復旧・部分成功・キャンセルを同様に整理する。
既存の NotificationPort の callback / UI 文言の分離、各 adapter の
正規化、wire version、網羅的表示 mapping と contract test は未完了。
本先行実装だけで #1206 の受入条件達成とはしない。
