---
name: test-selection
description: TABBIN の Vitest テストを選び、書き、実行する。回帰テストの追加、test:node / test:dom / test:changed / test:related の選択、coverage の確認に使う。実ブラウザの確認は e2e-testing、品質チェックの一括実行は check、原因不明の失敗は systematic-debugging。
---

# Vitest の選び方と書き方

設定の原本は `vitest.ci.config.ts`。対象ファイル、pool、isolate、しきい値は現在の設定で確かめる。

## 実行するコマンド

| 場面                             | コマンド                                        |
| -------------------------------- | ----------------------------------------------- |
| ロジック・DOM 不要な hook        | `bun run test:node <path>`                      |
| React コンポーネント・entrypoint | `bun run test:dom <path>`                       |
| 特定のテストだけ                 | 上に `-t "<テスト名>"` を付ける                 |
| 未 commit の変更に関係するもの   | `bun run test:changed`                          |
| 指定した実装に依存するもの       | `bun run test:related <実装の path>`            |
| commit / PR 前                   | `bun run test`、必要に応じ `bun run test:coverage` |

path を省くと project 全体を実行する。`test:changed` の比較元は HEAD なので、commit 済みの変更は拾わない。
素の `bunx vitest` は別設定の `vitest.config.ts` を読み、対象範囲が CI と異なる。

## node と dom の分かれ方

- `*.test.ts` と `*.node.test.tsx` は node、`*.test.tsx` と `*.dom.test.ts` は dom（happy-dom）で動く。
- DOM が必要な新しい `.ts` のテストは `*.dom.test.ts` と名付ける。例外の個別指定を増やさない。
- context の `domain` と `application` は node で動かす。Chrome API の mock だけでは DOM を必要とする理由にならない。
- happy-dom の互換性が原因と確かめた場合だけ、ファイル先頭の `// @vitest-environment jsdom` で切り替える。
- 詳しい規則は [coverage-thresholds.md](../../../docs/testing/coverage-thresholds.md) を参照。

## 書く順序

1. 要件と既存のテスト・fixture から、入力と観測できる結果を決める。バグは本番に近い操作で再現する。
2. 最小のテストを書き、期待した理由で失敗することを確かめる。構文・import・環境のエラーは証拠にしない。
   最初から通るなら、既に保証されているか再現が足りないかを調べる。
3. 契約を満たす最小の実装で通し、影響する既存テストも実行する。通ったまま重複や命名を整える。

挙動を変えない整理は、既存の回帰テストを先に確認し、足りない契約だけ足す。
挙動を変えない文書や設定は、既存の整形・schema・参照・同期の検査で確かめ、文言を写すテストを足さない。
実装が先にある場合も、他者の変更を消さず、隔離した修正前の状態で失敗を確かめる。

## 良いテストの条件

- mock の存在や呼び出し回数ではなく、利用者や呼び出し元が見る結果を検証する。
- mock は遅い処理や外部との境界に限り、依存する副作用と応答の形を保つ。本番コードにテスト専用の関数を足さない。
- 入力・権限・保存・ブラウザ API・利用者データの境界では、拒否、エラー、端の値も確かめる。
- 保存の修正は、保存後の再読み込みまで確かめる。
- 意味のあるテストの基準は [meaningful-tests.md](../../../docs/testing/meaningful-tests.md)、
  不安定なテストの扱いは [flaky-tests.md](../../../docs/testing/flaky-tests.md) を参照。

## coverage

`bun run test:coverage` で global と per-glob のしきい値をすべて満たす。値は `vitest.ci.config.ts` で決まる。
未達はテストで補い、しきい値の引き下げや対象からの除外で通さない。

同じ checkout で `bun run test:coverage` と `bun run quality:check` を同時に実行しない。
`src/lib/architecture/oxlintConfig.test.ts` が一時的な fixture を作るため、別の収集と重なると失敗する。
重なって失敗した場合は、先の検査が終わってから失敗した方だけを再実行する。
