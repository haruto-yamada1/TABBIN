# Context の失敗・再試行契約（#1206）

既存の例外型・Result・DTO は維持し、adapter で技術固有の失敗を正規化し、
Application で業務上の意味を表現する。Presentation / Runtime が翻訳と表示を担う。
全 Context を共通例外クラスへ強制的に移行しない。

## Saved Tabs の分類

`application/errors/classifySavedTabsFailure.ts` は既存の例外を安全な
分類へ射影する。各 code / reason の網羅性は Record 型で検査する。

| 分類            | 例                                       | 再試行                             |
| --------------- | ---------------------------------------- | ---------------------------------- |
| invalid-input   | 不正 URL / proposal                      | 入力修正後                         |
| invariant       | 不正 aggregate / integrity error         | 状態確認・復旧後に判断             |
| not-found       | 削除済み URL / target                    | 最新状態の取得後                   |
| conflict        | revision / stale preview / Undo conflict | 再取得・再計画後                   |
| unavailable     | storage recovery / tab limit             | 原因解消後                         |
| permission      | ブラウザー権限不足                       | 権限解消後                         |
| rejected        | NO_CHANGES                               | 同じ要求は再試行しない             |
| partial-success | URL open 後の保存更新失敗                | 実行済み効果を照合し、未実行分のみ |
| unknown         | 未分類例外 / commit failure              | 実行結果と状態を照合してから判断   |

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

## 失敗を受け取る境界

| 経路                 | 判定                                                           | 再実行・表示                                                                   |
| -------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 設定                 | readUserSettingsStrict が missing、invalid、unavailable を区別 | missing のみ初期値を認める。読取不能時は破壊操作を停止する                     |
| 保存                 | PersistenceRevisionConflictError を conflict に分類            | 最新の revision で再読込する。自動で上書きしない                               |
| タブを開いた後の更新 | UrlOpeningPostProcessingError を partial-success に分類        | 既に開いたタブを再度開かず、結果を照合する                                     |
| バックアップ         | BackupV2ImportErrorCode ごとの固定文言                         | プレビューの再取得、復元結果の照合を行う。復元失敗後に同じ要求を自動再送しない |
| AI                   | 利用者の中断と接続失敗を区別                                   | 中断時は再試行せず、通信障害に未信頼の応答本文を含めない                       |

通知の文言と Undo の callback は画面用の契約に置く。UseCase と IndexedDB の
依存には渡さない。Sonner の呼出し失敗時には固定の診断だけを記録し、既に成功した
操作を失敗として返さない。OS 通知は別の権限と実装を持つ。
