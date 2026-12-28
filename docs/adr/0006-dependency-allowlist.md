# ADR 0006: レイヤー依存を許可リスト化し、例外を baseline で管理する

- 状態: 採用
- 日付: 2026-12-02
- 関連: #1192、#1191、#1212、#1195、#1196、#1198、#1201

## 背景

`.dependency-cruiser.cjs` の従来ルールは「禁止リスト」中心で、
`src/contexts/*` 以外を発信側とする制約や、未分類 production path の
概念が無かった。#1212 で `tools/scripts/ci-contract/coverage-policy.ts`
が production 全件の所有者分類（fail closed）を確立したため、本 ADR は
その分類語彙（`context:` / `feature:` / `lib:` / `shared:` /
`app:composition` / `platform:entrypoints`）を土台に、依存方向の
許可リスト化と迂回防止を定める。

2026-12-01 の棚卸し実測: 1,537 modules / 7,019 dependencies、
従来ルールでの違反 0 件。許可リスト化で初めて見える未承認辺は
production で 4 辺のみで、残りはテスト / フィクスチャ起因だった。

## 決定

### 分類と依存行列

| From（production）                               | 許可する依存先                                                                                                       |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Context Domain                                   | 同一 Context の Domain、shared kernel、承認済み pure shared                                                          |
| Context Application                              | 同一 Context の Domain / Application、他 Context の public-api、shared kernel、承認済み pure shared                  |
| Context Presentation                             | Application の公開 use-case / DTO、同一 Context の Presentation、共通 UI（infrastructure へは composition 経由のみ） |
| Context Infrastructure                           | 同一 Context の Domain / Application 契約、技術 adapter（presentation / React / UI への依存は禁止）                  |
| Academy Domain / Application（移行前）           | Context と同じ行列を個別ルールで即時適用（#1195 で移行後に汎用ルールへ一本化）                                       |
| pure shared（utils / types / constants / hooks） | 業務 Context / feature へ依存しない                                                                                  |
| shared kernel（`src/contexts/shared/`）          | 業務 Context へ依存しない（public-api 経由も禁止）                                                                   |
| public-api.ts                                    | 同一 Context の Domain / Application の面のみ再 export する                                                          |
| composition / entrypoints                        | 配線専用。各層の生成・依存解決を担う                                                                                 |

分類の正は coverage-policy.ts（所有者）と本 ADR（layer / kind）で分担し、
未分類 production path は coverage 契約が fail closed で検出する。
新規 Context は cruiser 側の動的生成ルール（Context 名を directory から
取得）で自動的に許可リストの対象になる。

### 許可リスト化の方式

- Domain / Application は許可リストへ反転した（rule 名
  `no-<context>-domain-outside-allowlist` /
  `no-<context>-application-outside-allowlist`、Academy は
  `no-academy-*`）。`to` が `src/` 配下で許可集合に無い辺は error。
- Context の Presentation / Infrastructure にも許可リストを適用する。
  前者は同じ Context の表示・入力出力契約・use-case、共通 UI、翻訳、
  ナビゲーション等の個別モジュールを参照できる。後者は同じ Context の
  Domain・入出力契約と adapter、ブラウザ・保存・ログ等の技術実装に限る。
  Saved Tabs 固有の公開 mapper・service・factory はファイル名で限定し、
  AI ウィジェットを表示できるのは SavedTabsChatWidgetBridge のみとする。
  Academy の演習データ生成に必要な Saved Tabs 公開 API への依存は
  Infrastructure に限定する（#1195 で Context に移動後）。
- 公開 API は自 Context 内の Domain / Application のみを参照する。
  shared kernel・承認済み pure shared の内部依存先も契約に限定する。
  内層の外部依存はスキーマ検証の zod のみを許可する。
  共有 UI から配線層やプラットフォームへの逆流を禁止する。
  sidebar.tsx は開閉設定の専用アダプターのみ利用できる。
- 2 段階迂回（domain → lib → runtime 等）は、Domain の直接依存先を
  承認済み pure shared の個別 file に限定し、pure shared 側から業務
  コードへの辺を禁止することで辺を局所化して断つ。
- type-only / re-export / dynamic import / alias / 相対 path は
  dependency-cruiser の解決（`tsPreCompilationDeps: true`）が対象とし、
  fixture で各迂回が error になることを検証する。
- production → test / fixture / testing への依存は
  `no-production-to-test-fixtures` で禁止する。テストファイル自体は
  許可リストの対象外とし、専用ルール（例:
  `no-presentation-tests-to-domain`）で律する。

### 承認済み pure shared

Domain / Application から依存できる pure shared は、型のみ・純粋関数で
副作用が無く、業務コードへ逆依存しないことをレビューで確認した
個別 file のみとする（現行: `src/lib/persistence/jsonValue.ts`、
`src/constants/fontSize.ts`、`src/types/background.ts`、
`src/utils/handlePromiseSettlement.ts`）。追加は本 ADR と cruiser 設定の
変更を伴うレビュー必須事項とする。

### 例外 baseline の運用

- 移行用例外は `src/lib/architecture/architecture-exception-baseline.ts`
  に辺・理由・所有者・期限・割当 Issue 付きで列挙し、cruiser 側の
  個別除外と 1 対 1 で対応させる。対応のずれ・期限切れ・解消済み
  entry の残置は baseline テストが CI で失敗させる。
- 初期の 5 辺はすべて解消した。テストで台帳が空であることを確認し、
  移行用例外の再追加を防ぐ。
  専用ルールの禁止対象が一般ルールと同じ集合であること、個別の例外が
  対象ファイルに完全一致することも検査する。
- saved-tabs の設定読込は、保存形式の検証とプロンプトの正規化を
  ストレージアダプターから受け取る。表示前の初期値に AI の文言は不要であり、
  プロンプトの初期値は設定の読込時に供給する。Domain から旧機能と
  ストレージへ向かう 2 辺の例外を廃止した。
- AI ツールの名称とメッセージキーは定数として管理し、翻訳は
  `features/i18n/lib/aiChatTools.ts` が担当する。
  旧定数から翻訳実装へ向かう 2 辺を再度導入すると一般規則で失敗する。
- Academy の評価テストを `src/app/composition/` に移し、
  Application から composition へ向かう例外を廃止した（#1195）。
- その他の確認対象
  - components → features 26 辺、lib → features 43 辺の逆流は実測済み。
    lib / components の細分と分解は本 Issue の範囲外とし、#1201 の
    最終適合監査で扱う（新規の逆流は各行列ルールで増えない）。

### ツールの役割分担

- dependency-cruiser: import graph の source of truth（方向・迂回・循環・
  未解決）。
- Oxlint: API 使用制約（browser API 等）と alias 直接 import の早期検出。
- coverage-policy: production file の所有者分類と未分類検出。

## 検証

- `bun run arch:check`: 1,541 modules / 7,025 dependencies、違反 0 件
  （本変更の新規 file を含む）。
- fixture（`src/lib/architecture/dependencyCruiserConfig.test.ts`）:
  許可辺・禁止辺・2 段階迂回・barrel / type-only / dynamic import・
  shared 逆流・未分類相当の新規 Context 自動適用・production →
  fixture が、実 cruiser 実行で意図通り成功 / 失敗する。

### 統合時の共有契約と永続化所有権

`layerContracts` は Context とレイヤーの組ごとに参照できる契約を限定する。
URL とドメイン名の純粋な正規化、ネットワーク許可値の定数、チャート型、
Capture のメッセージ検証、バックアップ形式と容量見積もりが対象となる。
容量判定は見積もりポートを引数で受け取り、ブラウザのストレージに接続しない。
`contractImports` が各契約の依存先も個別に検査する。再エクスポートや型のみの
参照を含め、登録していない保存実装や業務層へ転送する変更は拒否する。
環境の時刻、翻訳、ストレージの操作はこの分類に含めない。

全体置換と復旧スナップショットの本番の所有者は
`src/app/composition/optionsBackupRecovery.ts` に限定する。これは機能を
削除するまで必要な書き込み権限である。移行中の一時例外とは分けて、
`architectureExceptionBaseline.test.ts` で両方の書き込み先、対象範囲、
テスト用の除外、本番の所有者を完全一致で検査する。
