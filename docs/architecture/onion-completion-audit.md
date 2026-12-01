# Onion Architecture 最終適合監査台帳

対象: #1191 / #1201

## 状態

**未承認（統合前）**。この文書は先行監査台帳であり、最終監査の結果ではない。
調査基準 develop: `e3fa17e0237aa6873ed6ea26682b366e1bc1ddf0`。
全関連 PR 統合後に新しい develop SHA を固定して計測し直す。
PR 作成や Issue close のみを受入条件達成の証拠にしない。

## 関連 Issue の証拠索引

| Issue | 関連 PR | 確認対象 | 最終監査判定 |
| --- | --- | --- | --- |
| [#1192](https://github.com/haruto-yamada1/TABBIN/issues/1192) | [#1228](https://github.com/haruto-yamada1/TABBIN/pull/1228) | 依存境界・例外 | 未検証 |
| [#1193](https://github.com/haruto-yamada1/TABBIN/issues/1193) | [#1227](https://github.com/haruto-yamada1/TABBIN/pull/1227) | Composition / Domain | 未検証 |
| [#1194](https://github.com/haruto-yamada1/TABBIN/issues/1194) | [#1224](https://github.com/haruto-yamada1/TABBIN/pull/1224) | 永続化 capability | 未検証 |
| [#1195](https://github.com/haruto-yamada1/TABBIN/issues/1195) | [#1229](https://github.com/haruto-yamada1/TABBIN/pull/1229) | Academy | 未検証 |
| [#1196](https://github.com/haruto-yamada1/TABBIN/issues/1196) | [#1231](https://github.com/haruto-yamada1/TABBIN/pull/1231) | AI Chat | 未検証 |
| [#1197](https://github.com/haruto-yamada1/TABBIN/issues/1197) | [#1232](https://github.com/haruto-yamada1/TABBIN/pull/1232) | Analytics | 未検証 |
| [#1198](https://github.com/haruto-yamada1/TABBIN/issues/1198) | [#1230](https://github.com/haruto-yamada1/TABBIN/pull/1230) | Settings | 未検証 |
| [#1199](https://github.com/haruto-yamada1/TABBIN/issues/1199) | [#1233](https://github.com/haruto-yamada1/TABBIN/pull/1233) | Runtime | 未検証 |
| [#1200](https://github.com/haruto-yamada1/TABBIN/issues/1200) | [#1235](https://github.com/haruto-yamada1/TABBIN/pull/1235) | 内層純粋性 | 未検証 |
| [#1202](https://github.com/haruto-yamada1/TABBIN/issues/1202) | [#1223](https://github.com/haruto-yamada1/TABBIN/pull/1223) | Aggregate invariant | 未検証 |
| [#1203](https://github.com/haruto-yamada1/TABBIN/issues/1203) | [#1226](https://github.com/haruto-yamada1/TABBIN/pull/1226) | DI / Proxy | 未検証 |
| [#1204](https://github.com/haruto-yamada1/TABBIN/issues/1204) | [#1225](https://github.com/haruto-yamada1/TABBIN/pull/1225) | Command / Query | 未検証 |
| [#1205](https://github.com/haruto-yamada1/TABBIN/issues/1205) | [#1234](https://github.com/haruto-yamada1/TABBIN/pull/1234) | Presentation lifecycle | 未検証 |
| [#1206](https://github.com/haruto-yamada1/TABBIN/issues/1206) | [#1220](https://github.com/haruto-yamada1/TABBIN/pull/1220) | Typed errors | 未検証 |
| [#1207](https://github.com/haruto-yamada1/TABBIN/issues/1207) | 既存 closed Issue の証拠を再確認 | CI gate | 未検証 |
| [#1208](https://github.com/haruto-yamada1/TABBIN/issues/1208) | [#1219](https://github.com/haruto-yamada1/TABBIN/pull/1219) | Mutation | 未検証 |
| [#1211](https://github.com/haruto-yamada1/TABBIN/issues/1211) | 既存 closed Issue の証拠を再確認 | 独立 CLI | 未検証 |
| [#1212](https://github.com/haruto-yamada1/TABBIN/issues/1212) | 既存 closed Issue の証拠を再確認 | Coverage ownership | 未検証 |
| [#1213](https://github.com/haruto-yamada1/TABBIN/issues/1213) | [#1218](https://github.com/haruto-yamada1/TABBIN/pull/1218) | Test discovery | 未検証 |
| [#1214](https://github.com/haruto-yamada1/TABBIN/issues/1214) | [#1221](https://github.com/haruto-yamada1/TABBIN/pull/1221) | 必須 CI step | 未検証 |
| [#1215](https://github.com/haruto-yamada1/TABBIN/issues/1215) | [#1222](https://github.com/haruto-yamada1/TABBIN/pull/1222) | 性能予算 | 未検証 |

## Context map（移行目標、現状の適合性は未検証）

| Context | 所有する業務ルール・データ | 境界 |
| --- | --- | --- |
| Saved Tabs | URL、グループ、カテゴリ、保存・復元 | command/query、repository port |
| Settings | 設定の妥当性・読み書き | typed settings contract |
| AI Chat | 会話、メッセージ、検索 | conversation repository / LLM port |
| Analytics | 集計、分析ビュー | projection / query、view repository |
| Academy | 教材、進捗 | 学習 domain / progress port |
| Extension Runtime | イベント、reminder、ブラウザ連携 | entrypoint / adapter |

内層 Domain は外層に依存しない。Application は Domain と port を使用し、
Infrastructure は port を実装する。Presentation は application contract を利用し、
Composition は実装を組み立てる。Context 間は公開契約を経由する。
navigation、i18n、pure UI は業務所有権がない場合に限り四層化を要求しない。
shared/platform には業務ロジックを逆流させない。

この表は監査時に production graph と writer inventory に突合し、
実際の store/read/write の所有者、公開 API、adapter、例外を具体的に追記する。

## 計測台帳

| 指標 | 合格条件 | 実測 |
| --- | --- | --- |
| 未分類 production module | 0 | 未実行 |
| 未承認の禁止依存 | 0 | 未実行 |
| 循環依存 | 0 | 未実行 |
| 期限付き移行例外 | 0 | 未実行 |
| 必須 CI の欠落・skip | 0 | 未実行 |
| Coverage policy 未割当 | 0 | 未実行 |
| 性能 matrix / work budget 違反 | 0 | 未実行 |

各計測は commit SHA、コマンド、exit status、出力または CI run URL を保存する。
ゼロ件の出力が検査対象ゼロによるものではないことも確認する。

## 実行順

1. 関連21 Issueの受入条件とPRの差分・レビュー・CIを照合。未達があれば統合完了扱いにしない。
2. 最新 develop を固定し production graph を抽出、所有権と layer matrix を照合。
3. 新規 Context・禁止依存・production→test の負例を実行し、検査が失敗する証拠を採取。
4. 独立 CLI 自己除外、部分移行の coverage policy 消失、誤 environment、
   必須 step 削除/skip、性能予算の弱体化もそれぞれ実際の入口から拒否されることを確認。
5. 下記 gate を個別実行し、Chrome / Firefox / IndexedDB / backup / Academy / AI /
   performance の関連回帰を確認。
6. DDD guide、AGENTS、README、ADR、writer inventory、命名規約を graph に合わせて更新。
7. 残存例外と未検証項目がゼロになった時点で最終監査を承認する。

## Gate 実行記録

| コマンド | exit status | 証拠 |
| --- | --- | --- |
| `bun run arch:check` | 未実行 | 未採取 |
| `bun run lint` | 未実行 | 未採取 |
| `bun run compile` | 未実行 | 未採取 |
| `bun run test:coverage` | 未実行 | 未採取 |
| `bun run test:persistence:model` | 未実行 | 未採取 |
| `bun run test:indexeddb:browsers` | 未実行 | 未採取 |
| `bun run academy:check` | 未実行 | 未採取 |
| `bun run quality:check` | 未実行 | 未採取 |

## 例外申請

例外には依存元/先の具体的な path、理由、代替案、所有者、期限、
対応 Issue、検査方法を記録する。広い ignore、検査無効化、unsafe cast による
回避を認めない。期限切れ、所有者不明、未承認の例外は合格としない。

## 統合上の注意

依存 PR は base 側から順にレビュー・統合し、子 PR を develop へ
retarget して差分と CI を再確認する。coverage ledger と CI 設定の変更は
競合解消時に両方の検査を残す。
この監査台帳自身を merge しても #1201 / #1191 の完了にはならない。
