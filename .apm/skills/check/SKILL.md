---
name: check
description: "品質チェック（format / lint / type / test）を agent:check でまとめて実行し、失敗を修正して再実行する。「品質チェックを実行して」「CI の quality check 失敗を修正して」で使う。個別のテストは test-selection、原因不明の失敗は systematic-debugging。README の要約や設計案には使わない。"
---

# 品質チェック

## 実行

1. `bun run agent:check` を実行する。これが唯一の実行入口である。
2. `CHECK_RESULT` と `CHECK_LOG` を読む。`OK` なら短く報告して終了、`ERROR` なら修正ループへ。

## 自動修正ループ

1. ログから `error TS\d+`/`FAIL`/`AssertionError`/`TypeError`/`SyntaxError` を抽出（40 行）。
2. 原因のファイルだけ読み、広範囲を触らない。
3. 修正後に再実行。最大 5 反復で打ち切り、未解決なら残件と次アクションを提示。同じ失敗が 2 回続いたら先に止める。

## 出力方針

- ログ全文は貼らない。1 行サマリー（`✅`/`❌`）、主要失敗 1〜5 件、変更ファイルのみ。

## ガードレール

- `eval` 禁止。無関係ファイルを変更しない。「ログ抽出 → 修正 → 再実行」の順。
- テストの削除・skip・期待値の緩和、品質設定の変更で通さない。収束しない場合はブロッカーを報告。
