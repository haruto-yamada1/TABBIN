# Onion Architecture 最終適合監査台帳（事前検証）

対象: #1191 / #1201

2026-12-27 の[全22件の統合候補の再計測](./onion-integration-check.md)では、
規則違反・循環・未分類・#1192 の移行例外は各 0 件。系統間の競合と残る逆方向の参照は別に記録した。
以下は 12 月 2 日時点の記録で、現在の各 PR の合否や受入条件の判定には使用しない。

## 状態

**未承認（統合前・事前検証）**。この文書は全関連 PR の統合前に作成した
事前検証台帳であり、正式な最終監査の結果ではない。
事前検証の基準 develop: `e3fa17e0237aa6873ed6ea26682b366e1bc1ddf0`。
本台帳の事前検証実施日: 2026-12-02（各 PR の head と check-runs を
GitHub API で実測）。全関連 PR 統合後に新しい develop SHA を固定して
計測し直し、正式な最終監査を行う。
PR 作成や Issue close のみを受入条件達成の証拠にしない。

事前検証の集計: 全 22 Issue 中、満たす 4 件（統合済み）・部分 17 件・
未達 1 件（#1201 自身）。「部分」は実装 PR が存在するが未統合であり、
統合後の develop で受入条件を再判定するまでは完了扱いにしない。

## 関連 Issue の証拠索引（事前検証）

| Issue | 関連 PR         | head                              | CI（check-runs 実測）                        | 事前検証判定                                                                    |
| ----- | --------------- | --------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------- |
| #1192 | #1228           | `3a40c722`                        | 失敗なし（24 checks）                        | 部分（未統合。baseline 5 件は下記残存）                                         |
| #1193 | #1227           | `e61ba359`                        | Vitest / Coverage 失敗                       | 部分（CI 未達）                                                                 |
| #1194 | #1224           | `50acd94c`                        | 失敗なし（21 checks）                        | 部分（未統合）                                                                  |
| #1195 | #1229           | `14bbbe78`                        | Vitest / Coverage 失敗                       | 部分（CI 未達）                                                                 |
| #1196 | #1231           | `57991962`                        | Vitest / Build / Lint / Coverage 等 5 件失敗 | 部分（CI 未達）                                                                 |
| #1197 | #1232           | `1b335784`                        | Vitest / Build / Lint / Coverage 等 5 件失敗 | 部分（CI 未達。presentation 物理移動は残存）                                    |
| #1198 | #1230           | `1f24735e`                        | Vitest / Lint / Coverage 失敗                | 部分（CI 未達。Options サブ hook は残存）                                       |
| #1199 | #1233           | `472a0621`                        | 4 件失敗・3 件実行中（実測時点）             | 部分（CI 未達）                                                                 |
| #1200 | #1235           | `86d6fcf7`                        | Lint 失敗                                    | 部分（CI 未達。台帳例外は下記残存）                                             |
| #1201 | #1236（本 PR）  | 本文参照                          | 本 PR の CI を参照                           | 未達（事前検証のみ。正式監査は統合後）                                          |
| #1202 | #1223           | `e6d32924`                        | CodeRabbit check のみ失敗                    | 部分（未統合）                                                                  |
| #1203 | #1226           | `3aa6a25c`                        | 失敗なし（19 checks）                        | 部分（未統合）                                                                  |
| #1204 | #1225           | `4dbef08d`                        | 失敗なし（19 checks）                        | 部分（未統合）                                                                  |
| #1205 | #1234           | `760ed091`                        | 失敗なし（19 checks）                        | 部分（未統合。巨大ファイル分割・互換 ViewModel 廃止は残存）                     |
| #1206 | #1220           | `5732007a`                        | Lint 失敗                                    | 部分（CI 未達。NotificationPort 分離・wire version は残存、#1220 は Refs 扱い） |
| #1207 | #1209（merged） | `df6a0897`                        | merged                                       | 満たす（統合済み。正式監査で再確認）                                            |
| #1208 | #1219           | `2eb0f42c`                        | Lint 失敗                                    | 部分（CI 未達）                                                                 |
| #1211 | #1216（merged） | `9797a833`                        | merged                                       | 満たす（統合済み。正式監査で再確認）                                            |
| #1212 | #1217（merged） | `bcfdcc04`                        | merged                                       | 満たす（統合済み。正式監査で再確認）                                            |
| #1213 | #1218（merged） | develop `e3fa17e` が merge commit | merged                                       | 満たす（統合済み。正式監査で再確認）                                            |
| #1214 | #1221           | `1b03a588`                        | 失敗なし（24 checks）                        | 部分（未統合）                                                                  |
| #1215 | #1222           | `65dfa558`                        | Vitest / Coverage 失敗                       | 部分（CI 未達）                                                                 |

## Context map（移行目標、現状の適合性は未検証）

| Context           | 所有する業務ルール・データ          | 境界                                |
| ----------------- | ----------------------------------- | ----------------------------------- |
| Saved Tabs        | URL、グループ、カテゴリ、保存・復元 | command/query、repository port      |
| Settings          | 設定の妥当性・読み書き              | typed settings contract             |
| AI Chat           | 会話、メッセージ、検索              | conversation repository / LLM port  |
| Analytics         | 集計、分析ビュー                    | projection / query、view repository |
| Academy           | 教材、進捗                          | 学習 domain / progress port         |
| Extension Runtime | イベント、reminder、ブラウザ連携    | entrypoint / adapter                |

内層 Domain は外層に依存しない。Application は Domain と port を使用し、
Infrastructure は port を実装する。Presentation は application contract を利用し、
Composition は実装を組み立てる。Context 間は公開契約を経由する。
navigation、i18n、pure UI は業務所有権がない場合に限り四層化を要求しない。
shared/platform には業務ロジックを逆流させない。

この表は正式監査時に production graph と writer inventory に突合し、
実際の store/read/write の所有者、公開 API、adapter、例外を具体的に追記する。
事前検証では develop `e3fa17e` 時点の `verify:storage-writer-inventory` が
成功したことのみを確認した。

## 計測台帳（事前検証、基準は develop `e3fa17e` + 本台帳）

| 指標                                    | 合格条件 | 実測                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 未承認の禁止依存・循環（arch:check）    | 0        | 0 件（1,537 modules / 7,019 dependencies を走査。対象ゼロではない）                                                                                                                                                                                                                                                                                                                                    |
| 未分類 production module（CI contract） | 0        | `verify:vitest-ci-contract` 成功: production 911 files を分類、unit test 606 files（dom 193 / node 413）                                                                                                                                                                                                                                                                                               |
| 必須 CI の欠落・skip                    | 0        | 未判定: CI 上で必須 step が欠落・skip されていないかは CI 実行結果でのみ判定でき、ローカル再現では確認できない。ローカル再現の結果は下記 Gate 実行記録に別記し、本指標の根拠にはしない。統合後の develop の CI で判定する                                                                                                                                                                              |
| 期限付き移行例外                        | 0        | 未達: #1192 baseline 5 件（期限 2027-03-31、割当 Issue 付き）が残存                                                                                                                                                                                                                                                                                                                                    |
| components/lib → features 逆流          | 0        | 未達: 69 辺が #1192 baseline 経由で #1201 割当。本 PR では解消しない（理由は残存事項）。計測方法: `node tools/legacy-tooling/arch-check.mjs --config .dependency-cruiser.cjs src --output-type json` の出力で、依存元が `src/components/**` または `src/lib/**`、依存先（resolved）が `src/features/**` の辺を数える。本台帳ブランチ head で再計測し 69 辺を再現（arch:check の違反 0 件とは別の計測） |
| 性能 matrix / work budget 違反          | 0        | 未実行（統合後に #1215 の契約で判定）                                                                                                                                                                                                                                                                                                                                                                  |

各計測は commit SHA、コマンド、exit status、出力または CI run URL を保存する。
ゼロ件の出力が検査対象ゼロによるものではないことも確認する。

## 残存事項（#1201 割当分を含む、統合後の作業）

- components/lib → features 逆流 69 辺: 解消には production コードの
  大規模な移動が要り、未統合の各 Context 移行 PR と競合するため、
  本事前検証 PR（docs のみ）では解消できない。全 PR 統合後の develop で
  辺を再実測し、移動先 Context の確定後に解消する。
- #1192 baseline 5 件（期限 2027-03-31、割当 Issue 付き）: 期限付き例外が
  残る間は #1201 の受入条件「期限付き移行例外 0」を満たさない。
- #1205: 巨大ファイル分割・互換 ViewModel 廃止が残存。
- #1206: NotificationPort 分離・wire version が残存（PR #1220 は Refs 扱い）。
- #1197: presentation の物理移動が残存。
- #1198: Options サブ hook 分離が残存。
- #1200: 台帳例外（branded cast 8 件・complexity 2 件・400 行超 5 ファイル）が残存。

## 実行順（正式な最終監査）

1. 関連 21 Issue の受入条件と PR の差分・レビュー・CI を照合。未達があれば統合完了扱いにしない。
2. 最新 develop を固定し production graph を抽出、所有権と layer matrix を照合。
3. 新規 Context・禁止依存・production→test の負例を実行し、検査が失敗する証拠を採取。
4. 独立 CLI 自己除外、部分移行の coverage policy 消失、誤 environment、
   必須 step 削除/skip、性能予算の弱体化もそれぞれ実際の入口から拒否されることを確認。
5. 下記 gate を個別実行し、Chrome / Firefox / IndexedDB / backup / Academy / AI /
   performance の関連回帰を確認。
6. DDD guide、AGENTS、README、ADR、writer inventory、命名規約を graph に合わせて更新。
7. 残存例外と未検証項目がゼロになった時点で最終監査を承認する。

## Gate 実行記録（事前検証、本台帳ブランチで実測）

| コマンド                                  | exit status | 証拠                                                                                                          |
| ----------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------- |
| `bun run arch:check`                      | 0           | 違反 0 件（1,537 modules / 7,019 dependencies）                                                               |
| `bun run lint`                            | 0           | 0 warnings / 0 errors（1,754 files）                                                                          |
| `bun run compile`                         | 0           | 型エラーなし                                                                                                  |
| `bun run format:check`                    | 0           | 修正前は本台帳 md の整形違反で失敗（CI の Lint & Type Check 失敗の原因）。oxfmt で修正後に全 2,148 files 通過 |
| `bun run verify:toolchain-versions`       | 0           | Node 24.22.1 / Bun 1.3.14                                                                                     |
| `bun run verify:firefox-source`           | 0           | src/** が契約通過                                                                                             |
| `bun run verify:tooling-dependencies`     | 0           | -                                                                                                             |
| `bun run verify:storage-writer-inventory` | 0           | writer inventory 検証成功                                                                                     |
| `bun run verify:vitest-ci-contract`       | 0           | production 911 files / test 606 files                                                                         |
| `bun run test:vitest-ci-contract`         | 0           | skip 0                                                                                                        |
| `bun run academy:check`                   | 0           | lessons 8 / videos 16                                                                                         |
| `bun run validate:html`                   | 0           | -                                                                                                             |
| `bun run test:coverage`                   | 未実行      | 統合後の develop で実施（事前検証では未実施と明記）                                                           |
| `bun run test:persistence:model`          | 未実行      | 統合後の develop で実施                                                                                       |
| `bun run test:indexeddb:browsers`         | 未実行      | 統合後の develop で実施                                                                                       |
| `bun run quality:check`                   | 未実行      | 個別 gate で代替し、統合後に一括実施                                                                          |

## 例外申請

例外には依存元/先の具体的な path、理由、代替案、所有者、期限、
対応 Issue、検査方法を記録する。広い ignore、検査無効化、unsafe cast による
回避を認めない。期限切れ、所有者不明、未承認の例外は合格としない。

## 統合上の注意

依存 PR は base 側から順にレビュー・統合し、子 PR を develop へ
retarget して差分と CI を再確認する。coverage ledger と CI 設定の変更は
競合解消時に両方の検査を残す。
この監査台帳自身を merge しても #1201 / #1191 の完了にはならない。
