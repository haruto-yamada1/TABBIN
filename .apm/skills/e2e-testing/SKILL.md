---
name: e2e-testing
description: TABBIN の拡張を実ブラウザで確かめる Playwright E2E の追加・変更・調査と、Academy の動画撮影に使う。画面や background をまたぐ流れ、browser API でしか再現しない不具合が対象。ロジックや部品単位の確認は test-selection。
---

# 拡張機能の E2E

## 対象を決める

- 拡張の entrypoint を読み込み、主要な画面を移動する流れ
- タブやプロジェクトの保存、復元、削除、import、export
- タブ、window、通知、storage を変える background の操作
- popup、options、saved-tabs の状態を揃える必要がある流れ

ブラウザの動作が本質でないものは Vitest に置く。

## Academy の実ブラウザ撮影

起動・操作の前に [撮影 README](../../../tools/academy/recording/README.md) と
[ADR 0004](../../../docs/adr/0004-academy-native-recording.md) を読む。
README の「AI が再撮影する前の確認」は、過去の run の成功を流用する前にも確認する。
専用 launcher と現在の native UI を対応付け、実操作・OS 録画・保存検証・原本レビューを
それぞれの証跡で確かめる。GUI 操作と録画の方式・権限は、使うツールの規約と本人の許可範囲に従う。

## 書いて実行する

1. `e2e/` の既存テストと fixture、helper を確認して再利用する。一般的な web アプリの `baseURL` を前提にしない。
2. 同じ引数に `--list` を付け、意図したファイルと件数だけが選ばれることを確かめてから実行する。

   ```bash
   bun run e2e e2e/options.extension.spec.ts --project=extension --workers=1 --list
   ```

   位置引数は OR 条件で、追加すると全体が選ばれることがある。空白や `|` を含む `--grep` は、
   引用を保てる方法で実行する。
3. selector は利用者に見える役割や名前を使う。適切な対象がない場合だけ test id を足す。
4. 不安定な失敗には固定の sleep ではなく、待つべき画面や storage の状態を指定する。
5. screenshot、trace、video は原因の特定に使い、生成された report を commit しない。

## 失敗を分ける

- 起動前の `EPERM`、`Operation not permitted` は assertion の失敗と分け、同じコマンドを必要な権限で一度だけ
  再実行する。別ブラウザへの切替、`--no-sandbox`、保護設定の無効化、timeout の増加で回避しない。
- 実行ファイルが見つからなければ、既存の設定先を確認する。自動で download やインストールをしない。
- native Firefox を含む検査は、build の前に `bun run verify:firefox-smoke-environment` を実行する。
  失敗は環境の問題として報告し、skip や成功に変えない。存在の確認と実際の起動成功は別の証拠とする。
- 全体実行の失敗は、保存したログを先に読み、失敗した対象だけを同じ条件で調べる。
  既存の不具合と判断するには変更前と比べる。単独の再実行の成功で全体の成功を主張しない。

長い実行のログ保存は
[コンテキスト最適化](../../../docs/maintenance/codex-context-optimization.md#検証引数と失敗ログの保持) を参照。

## 完了条件

- テストが利用者に見える挙動またはブラウザの動作を覆い、可能なら元の不具合で失敗することを確かめている。
- 実行したコマンドと終了コード、環境不足で未完了の検査を分けて報告している。
- 全体の完了を報告する前に `bun run quality:check` と `bun run test:coverage` を通している。
  必須の検査が残る場合は、リリース可能や全検査成功と書かない。
