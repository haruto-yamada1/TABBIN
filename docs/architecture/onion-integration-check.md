# 全22件の仮統合での依存検査と再現手順

2026-12-27 に全 PR の head を一時的な Git オブジェクト領域で統合した。#1191 と #1201 の検証記録であり、実際の develop での最終判定は統合後に行う。

## 測定結果

基準の develop は `e3fa17e0237aa6873ed6ea26682b366e1bc1ddf0`、検査した Git tree は `8c35b4e154ba93db8b95dfb98a73774268280781`。この文書自身は測定後に更新するため、#1236 は更新前の SHA を使った。

| 指標                                                |        実測 |
| --------------------------------------------------- | ----------: |
| モジュール / 依存                                   | 1688 / 7485 |
| CI 契約上の製品ファイル / 未分類                    |    1020 / 0 |
| 規則違反 / 循環                                     |       0 / 0 |
| #1192 の期限付き移行例外                            |           0 |
| Context 間 / 他 Context の内部への依存              |      31 / 0 |
| components・lib から features への参照 / 重複排除後 |     60 / 59 |

12 月 20 日の候補には規則違反 31 件、期限付き移行例外 4 件、逆方向の参照 57 辺があった。その後、共有契約の許可先を直接・間接とも限定し、Settings の既定値と検証、AI の提案・翻訳・分析、Analytics の時計とカレンダーを依存先から分離した。旧 Academy テストの例外も含め、当初の 5 件はすべて撤去した。

### 翻訳経由の間接依存

初回の計測では画面が使う翻訳フックの再公開元から、設定リポジトリとブラウザストレージを静的に読み込めた。これは画面が書き込みを実行した証拠とは区別する。フックと表示用 Provider は I18nContext のみを読み込み、ストレージの購読と更新はアプリ起動時に組み立てる StoredLanguageProvider に移した。Provider への直接依存と、フックからアダプターを再公開する負例を実 CLI で検証した。

## Context と層

グラフ全体を依存元で分類した。型、テスト、同じファイルへの複数の参照も含む。その他は公開 API とテスト補助などを指す。

| 依存元            | Domain | Application | Infrastructure | Presentation | その他 |
| ----------------- | -----: | ----------: | -------------: | -----------: | -----: |
| academy           |     11 |          52 |             13 |          134 |     26 |
| ai-chat           |     17 |          22 |             24 |            0 |     24 |
| analytics         |     35 |          22 |              3 |           90 |      8 |
| backup            |      0 |          82 |              0 |            0 |      9 |
| extension-runtime |      7 |          57 |              9 |            0 |     15 |
| saved-tabs        |    280 |        1130 |            483 |         1905 |     60 |
| settings          |      5 |           8 |              3 |            3 |      8 |

他 Context への依存先は全件が `public-api.ts`。公開 API の利用でも、必要な権限とデータに限定する。

| 依存元     | 依存先     | 件数 |
| ---------- | ---------- | ---: |
| academy    | saved-tabs |    3 |
| ai-chat    | saved-tabs |    2 |
| backup     | saved-tabs |   10 |
| backup     | settings   |   10 |
| saved-tabs | backup     |    5 |
| saved-tabs | settings   |    1 |

### 所有権と例外の扱い

- Saved Tabs は URL・コレクション・所属を所有する。AI の会話とメッセージ、Analytics の保存ビューはそれぞれの書き込み能力だけを渡す。全ストアを置換する配線は `src/app/composition/optionsBackupRecovery.ts` に限定し、対象アダプターと所有元の完全一致をテストする。これは移行待ちの許可ではなく、破壊的復旧に必要な恒久的制限である。
- Backup が利用する復旧レコードは復旧時の検証と保持に必要なデータで、全ストアへの書き込み権限を付与しない。Academy は練習用メモリー上で Saved Tabs の論理スナップショットを使う。両者の経路と、実 DB の revision・書き込み権限を分けて検査する。
- #1200 で追跡する branded ID、破損データ用 fixture、ファイル行数の例外は #1192 の依存例外とは別に管理する。Proxy を使う旧テストスタブの許可は移行前ソースにだけ有効で、統合候補には適用されない。

## components / lib から features への参照

直接参照を消すための再エクスポートは行わない。参照先ごとの性質を下表に記録した。製品経路の集計からはテスト、story、テスト支援と fixture の参照元を除いた。

| 依存元     | 依存先           | 全件 | 製品経路 | 判断                                                                                                                        |
| ---------- | ---------------- | ---: | -------: | --------------------------------------------------------------------------------------------------------------------------- |
| components | i18n             |   26 |       23 | 文言・ロケールと表示フック。画面依存と業務判定を分け、翻訳は表示境界で解決する。                                            |
| lib        | ai-chat          |   11 |        6 | 添付・プロンプト・興味分析の互換経路。旧画面の廃止時に契約を絞り直す。実行 SDK は Provider と Tool のアダプターに限定する。 |
| lib        | i18n             |   14 |       10 | 文言・ロケールと表示フック。画面依存と業務判定を分け、翻訳は表示境界で解決する。                                            |
| lib        | navigation       |    3 |        1 | 拡張機能内の遷移と Storybook。画面遷移先の決定はルーティング側が所有する。                                                  |
| lib        | options          |    1 |        0 | Storybook の参照。製品からは参照しない。                                                                                    |
| lib        | review-reminders |    5 |        4 | 設定検証とスケジュール計算。既存の保存値との互換が必要であり、Runtime と設定の所有責任を分ける。                            |

初期の 69 辺からは 9 辺減少した。12 月 20 日から増えた 3 辺は、AI ツールの翻訳を担う 2 辺（うち 1 辺はテスト）と Storybook のテストから設定用 Provider への 1 辺である。製品経路ではテストと Storybook 支援を除く 44 辺を追跡する。許可規則の違反数と逆方向の参照数は別に追跡する。

## 統合順と対象 SHA

前提は親の履歴を保持する統合。各行で次の head を一度だけ取り込む。親を squash した場合は、旧親と子の差分を抽出し、更新済みの親を基準に一時ブランチで重複を確認する。既存 head の履歴を書き換えない。

|  順 |    PR | HEAD                                       |
| --: | ----: | ------------------------------------------ |
|   1 | #1238 | `d81f36a14c4dcb3ded0a71eca7c292bf806e2414` |
|   2 | #1237 | `a83412f670d13fa89d3b2dc2c18bb186f7159760` |
|   3 | #1239 | `d2f6b06e4d7511f8a3a8b9ebc61585ba662774d5` |
|   4 | #1240 | `29126a51e06fbc8695e758341d2ea134b9db0d8d` |
|   5 | #1219 | `76c3888aab5f7193e93ac25a69a3d20a90a86e9d` |
|   6 | #1221 | `eb589da75cceec78893b6edffea1bb8658251a78` |
|   7 | #1222 | `b872f6a9233b76d11b969dab96e1a4c9886b5dd9` |
|   8 | #1223 | `38726291d2890c1e7e82106df6706f7abcc39407` |
|   9 | #1224 | `b7623d389d1a1bc60ef0ccb5f6dddb9e4c0649ab` |
|  10 | #1225 | `95b96c42d6b9d8f2e6787e2036cae0cf40083142` |
|  11 | #1226 | `592290c62f21f896417d01958067f3773c98da81` |
|  12 | #1227 | `330c5c6b5e2020ea62f950c60d23794731c41c8c` |
|  13 | #1228 | `13f7dd5d6e74e6b989536246e5baeb03aa054381` |
|  14 | #1229 | `6d131353d29b2e67aaedf3a0fe46613e9dfe038e` |
|  15 | #1230 | `c2498b95897dd6b72638ba3060452479b619ba55` |
|  16 | #1231 | `a80312cf9c300d5eb80296577768914e1c3ca746` |
|  17 | #1232 | `35b4d65ed6c062434bd629727d4af8dcb18cefce` |
|  18 | #1233 | `d3f2e888caabd39d37fdbd13b1dead1043dddb5d` |
|  19 | #1234 | `f1bd61cd578d9bbdb7bd680e1bb5e057b63aa185` |
|  20 | #1220 | `1a2ccfaa15326ee9f8607b06d212c5a566589631` |
|  21 | #1235 | `ae62152caff7d3fbf8c6791acc42c1d12a493eb5` |
|  22 | #1236 | `c342032bdaf83de5135f38f47fd6298fb297d6e1` |

## 系統間の競合

11 ファイルで競合した。GitHub の各 PR とその直接の親との間だけを調べても、別系統間の競合は分からない。

| 取り込み時点 | 解決内容                                                                                                                                                                                                          |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1232        | `backgroundSavedTabsDataPlaneTypes.ts` で Analytics の読み取り型と Saved Tabs の業務ポートの両方を公開する。                                                                                                      |
| #1220        | `useTabOpeningHandlers.ts` で `openByUrl` とエラー分類を共存させる。カバレッジの対応表は元ファイルを和集合にし、通知ポートの後継ファイルも追加する。                                                              |
| #1235        | チャットウィジェットのテスト、プロンプト管理画面、設定アダプターの import を新しい型と翻訳の所有元に揃える。AI の旧 background ツールは composition への委譲を残す。解消された例外は Academy を含め台帳から除く。 |
| #1236        | DDD ガイドは既存の依存行列への参照と Context の説明を併記する。Academy の story は移行後のパスを保ち、障害試験のブラウザハーネスは Backup Context の検査を維持する。両者ともアプリと同じ設定用 Provider を使う。  |

加えて、テキスト競合を起こさない `src/app/composition/aiChatTools.ts` の説明文取得関数を `@/features/i18n/lib/aiChatTools` から読み込む。これを忘れると型検査が失敗する。

## 再検査

上表の順序で構成した隔離チェックアウトで Git tree を照合し、リポジトリ指定の Node と Bun で実行する。

```sh
git rev-parse HEAD^{tree}
bun install --frozen-lockfile
bun run verify:vitest-ci-contract
bun run verify:storage-writer-inventory
bun run security:audit
bun run quality:check
bun run test:coverage
bun run test:mutation
bun run test:persistence:model
bun run test:indexeddb:browsers
bun run e2e:release
bun run e2e:a11y
bun run academy:check
bun run perf:budget
node tools/legacy-tooling/arch-check.mjs --config .dependency-cruiser.cjs src --output-type json > /tmp/tabbin-graph.json
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
const { modules, summary } = JSON.parse(readFileSync('/tmp/tabbin-graph.json', 'utf8'))
const reverse = modules.filter(m => /^src\/(components|lib)\//.test(m.source)).flatMap(m => m.dependencies.filter(d => d.resolved.startsWith('src/features/')))
const cross = modules.flatMap(m => m.dependencies.filter(d => m.source.startsWith('src/contexts/') && d.resolved.startsWith('src/contexts/') && d.resolved.split('/')[2] !== m.source.split('/')[2]))
console.log({violations:summary.violations.length,reverse:reverse.length,cross:cross.length})
if (summary.violations.length || cross.some(d=>!d.resolved.endsWith('/public-api.ts'))) process.exitCode=1
JS
```

## 再現済みの検査

CI 契約で 647 テストファイルと 1,020 製品ファイルを照合。書き込み台帳、型、依存検査、High / Critical の監査と IndexedDB 状態モデルを実行した。例外や承認済みの脆弱性を新たに追加していない。

Linux では [#1232 の Firefox Extension Smoke](https://github.com/haruto-yamada1/TABBIN/actions/runs/51932676129/job/160565051480) と [#1233 の依存監査](https://github.com/haruto-yamada1/TABBIN/actions/runs/51965045017/job/160666746543) が成功。通常の PR では実行条件を満たさない手動ジョブは別に記録する。

仮統合で成功したブラウザ検証は IndexedDB Chromium・Firefox 64 件、リリース E2E 3 件、アクセシビリティ 32 件、性能予算 30 件。

Mutation は 916 変異中、テストで検出 812、時間切れ 2、生存 93、未通過 9。スコア 88.86 で下限 85 を維持した。

最初の全体検査では作業場の所属確認で 1 件失敗した。ハーネスの 46 件を単独で確認し、同じツリーで品質ゲート全体をやり直した。再実行では 8,339 件成功。既存のスキップ 1 件を成功数から除いた。グローバルとファイル別のカバレッジ閾値に合格した。

保存タブの Controller はモード別に起動・読取・削除の必要な操作だけを受け取る。古い読み取りの結果と失敗は後発の読取結果を上書きしない。カテゴリのキーワード削除は削除対象だけを指定し、別画面で追加された語と既存の所属を保持する。再表示直後のプロジェクト作成画面でも、Escape で閉じた後にトリガーへフォーカスが復帰することを確認した。

性能予算のレポートで 14 ケース各 3 回、計 42 サンプルに失敗 0 件を確認した。APM は原本から同期して一致検査を実行した。

実際の統合後は develop の新しい SHA で再測定する。並行変更の反映、手動 Firefox 検査、データ互換性の確認が終わるまでは Epic を閉じない。
