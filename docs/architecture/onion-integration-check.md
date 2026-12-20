# 全PRの仮統合で検出した依存違反

測定日 2026-12-20。#1201 は未達。実際の develop へのマージおよびリリースの承認は行っていない。

## 測定範囲

起点は `e3fa17e0237aa6873ed6ea26682b366e1bc1ddf0`。検査用の Git tree は `00bd11cdd56120dc19d9962e5ca77a48fb978e64`。各 PR の head を下記順で一時的に統合した。#1236 は測定前の台帳を使用した。計測値は正式な統合後に同じコマンドで更新する。

| PR    | HEAD                                       |
| ----- | ------------------------------------------ |
| #1238 | `ee4830ec7af60885ee3f0d9c92b3f083f8a5ca9e` |
| #1237 | `36c658e015dfde99aece5597e07ec335d9b44773` |
| #1239 | `deb9b079d8aac71f20c2055ce61550c8eabff56d` |
| #1240 | `892d1791f962adac03765c8bf3f14d1a2b2e9bc0` |
| #1219 | `a005704047441c603299e4ac0fcaf8b3c594974b` |
| #1220 | `e73f8df80b92e83c7381efa8564c2a0d506c7eac` |
| #1221 | `9a811b55765ffd046666b895b118e30d066e5246` |
| #1222 | `e736209e8638128d0f7e4322c7f43abf06cacd6d` |
| #1223 | `b2732195fc1af379569c4157e19c03fc45564e06` |
| #1224 | `a323516d82efa171d33e310a496371ef7dad40c8` |
| #1225 | `9833b5dd2cf59b21612ea803688a036a1bdf415b` |
| #1226 | `5379e710cfedba6c8008c521456757bddab78c4f` |
| #1227 | `fddf1af51e92c1449842793b60f8eeb68f12fc9d` |
| #1228 | `e43465d4d04a1512fcec67db30a61de2c72e5b3a` |
| #1229 | `6e314d18681eb7ffb686ef98cc3471003208234b` |
| #1230 | `9d89ae23be5d092325ae555fd40dd13f6980ec16` |
| #1231 | `abd9ee321d3d4c6fb6439b352aa2898dba229e74` |
| #1232 | `5121c2fb9197590ce318cc758c492483e263d2f6` |
| #1233 | `3e14a34f5106b0fbc8f279ca979c4257ff516662` |
| #1234 | `6ddb536a112db7b311304f93aff3ad99cc3d6c32` |
| #1235 | `44121fc626c40a91248bca15806bcb6a1889ae9e` |
| #1236 | `87e0b8e6d88f06ae951fc13511afd54d1217f42a` |

## 結果

1663 モジュールと 7387 依存から、規則違反 31 件、components / lib から features への依存 57 辺、Context 間の依存 29 辺を検出した。後ろの二つはテスト、型、公開 API 経由を含む全件数であり、違反と重複し得る。

初回の全22件の仮統合では23違反、逆流60辺だった。#1228 の強化で外層も検査するため、新旧の違反件数は検査対象が異なる。旧台帳の69辺、例外5件は単独ブランチの事前検証値。

### Context とレイヤー別の依存数

各行は依存元で分類した辺数。その他には公開 API とテスト用補助ファイル等を含む。

| Context           | Domain | Application | Infrastructure | Presentation | その他 | 規則違反 |
| ----------------- | -----: | ----------: | -------------: | -----------: | -----: | -------: |
| academy           |     11 |          52 |             13 |          134 |     26 |        0 |
| ai-chat           |     19 |          21 |             31 |            0 |     24 |        9 |
| analytics         |      7 |          19 |              3 |           89 |      8 |        3 |
| backup            |      0 |          58 |              0 |            0 |      9 |        6 |
| extension-runtime |      7 |          57 |              9 |            0 |     15 |        4 |
| saved-tabs        |    281 |        1114 |            485 |         1900 |     54 |        3 |
| settings          |      7 |           8 |              3 |            3 |      8 |        4 |

### 規則違反

| 規則                                                 | 依存元                                                                                   | 依存先                                               |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `no-ai-chat-domain-outside-allowlist`                | `src/contexts/ai-chat/domain/organizationProposal.ts`                                    | `src/contexts/saved-tabs/public-api.ts`              |
| `no-ai-chat-domain-outside-allowlist`                | `src/contexts/ai-chat/domain/savedUrlQuery.ts`                                           | `src/utils/localDateTime.ts`                         |
| `no-ai-chat-infrastructure-outside-allowlist`        | `src/contexts/ai-chat/infrastructure/AiChatToolSet.ts`                                   | `src/constants/aiChatTools.ts`                       |
| `no-ai-chat-infrastructure-outside-allowlist`        | `src/contexts/ai-chat/infrastructure/AiChatToolSet.ts`                                   | `src/contexts/analytics/public-api.ts`               |
| `no-ai-chat-infrastructure-outside-allowlist`        | `src/contexts/ai-chat/infrastructure/AiChatToolSet.ts`                                   | `src/contexts/saved-tabs/public-api.ts`              |
| `no-ai-chat-infrastructure-outside-allowlist`        | `src/contexts/ai-chat/infrastructure/AiChatToolSet.ts`                                   | `src/features/ai-chat/lib/inferInterests.ts`         |
| `no-ai-chat-infrastructure-outside-allowlist`        | `src/contexts/ai-chat/infrastructure/AiChatToolSet.ts`                                   | `src/features/ai-chat/types.ts`                      |
| `no-ai-chat-infrastructure-outside-allowlist`        | `src/contexts/ai-chat/infrastructure/AiChatToolSet.ts`                                   | `src/features/i18n/lib/language.ts`                  |
| `no-ai-chat-infrastructure-outside-allowlist`        | `src/contexts/ai-chat/infrastructure/AiChatToolSet.ts`                                   | `src/features/i18n/messages.ts`                      |
| `no-analytics-application-outside-allowlist`         | `src/contexts/analytics/application/queries/loadAnalyticsRecordsQuery.ts`                | `src/lib/url-filter.ts`                              |
| `no-analytics-domain-outside-allowlist`              | `src/contexts/analytics/domain/analytics.ts`                                             | `src/types/chart-spec.ts`                            |
| `no-analytics-domain-outside-allowlist`              | `src/contexts/analytics/domain/analytics.ts`                                             | `src/utils/localDateTime.ts`                         |
| `no-backup-application-outside-allowlist`            | `src/contexts/backup/application/BackupV2Inspector.ts`                                   | `src/lib/persistence/backupMigrationPipeline.ts`     |
| `no-backup-application-outside-allowlist`            | `src/contexts/backup/application/BackupV2Inspector.ts`                                   | `src/lib/persistence/backupSchema.ts`                |
| `no-backup-application-outside-allowlist`            | `src/contexts/backup/application/BackupV2ResourceUsage.ts`                               | `src/lib/persistence/backupResourcePolicy.ts`        |
| `no-backup-application-outside-allowlist`            | `src/contexts/backup/application/ExportBackupV2UseCase.ts`                               | `src/lib/persistence/backupResourcePolicy.ts`        |
| `no-backup-application-outside-allowlist`            | `src/contexts/backup/application/PreImportRecoverySnapshotService.ts`                    | `src/lib/persistence/backupResourcePolicy.ts`        |
| `no-backup-application-outside-allowlist`            | `src/contexts/backup/application/PreImportRecoverySnapshotService.ts`                    | `src/lib/persistence/capacity.ts`                    |
| `no-extension-runtime-application-outside-allowlist` | `src/contexts/extension-runtime/application/BackgroundMessageDispatcher.ts`              | `src/types/capture-preview.ts`                       |
| `no-extension-runtime-application-outside-allowlist` | `src/contexts/extension-runtime/application/BackgroundMessageDispatcher.ts`              | `src/types/link-capture.ts`                          |
| `no-extension-runtime-domain-outside-allowlist`      | `src/contexts/extension-runtime/domain/capturePlan.ts`                                   | `src/lib/url-filter.ts`                              |
| `no-extension-runtime-domain-outside-allowlist`      | `src/contexts/extension-runtime/domain/capturePlan.ts`                                   | `src/types/capture-preview.ts`                       |
| `no-pure-shared-to-business`                         | `src/types/storage.ts`                                                                   | `src/contexts/settings/domain/UserSettingsSchema.ts` |
| `no-saved-tabs-application-outside-allowlist`        | `src/contexts/saved-tabs/application/queries/buildBackgroundSavedTabsProjectionQuery.ts` | `src/utils/domain-normalize.ts`                      |
| `no-saved-tabs-application-outside-allowlist`        | `src/contexts/saved-tabs/application/services/BackgroundSavedTabsMutationsService.ts`    | `src/utils/domain-normalize.ts`                      |
| `no-saved-tabs-application-outside-allowlist`        | `src/contexts/saved-tabs/application/services/BackgroundSavedTabsService.ts`             | `src/lib/persistence/backupResourcePolicy.ts`        |
| `no-settings-domain-outside-allowlist`               | `src/contexts/settings/domain/defaultSettings.ts`                                        | `src/constants/productionNetworkPolicy.ts`           |
| `no-settings-domain-outside-allowlist`               | `src/contexts/settings/domain/defaultSettings.ts`                                        | `src/contexts/saved-tabs/public-api.ts`              |
| `no-settings-domain-outside-allowlist`               | `src/contexts/settings/domain/defaultSettings.ts`                                        | `src/features/ai-chat/lib/systemPromptPresets.ts`    |
| `no-settings-domain-outside-allowlist`               | `src/contexts/settings/domain/UserSettingsSchema.ts`                                     | `src/constants/productionNetworkPolicy.ts`           |
| `no-shared-contract-outside-allowlist`               | `src/types/ai-chat-protocol.ts`                                                          | `src/types/chart-spec.ts`                            |

### 移行例外

#1229 の Academy 移行で練習テストの例外を削除した。残る4件はいずれも期限が2027-03-31。理由と実際の参照を対応させた。

- #1196　`src/contexts/saved-tabs/domain/services/UserSettingsDefaults.ts` → `src/features/ai-chat/lib/systemPromptPresets.ts`　ユーザー設定の既定値が AI チャットの system prompt preset を参照する legacy 依存。ai-chat Context 分離で解消する（実在）。
- #1198　`src/contexts/saved-tabs/domain/services/UserSettingsDefaults.ts` → `src/lib/storage/zod-storage.ts`　ユーザー設定の既定値検証が storage の zod schema を再利用する legacy 依存。設定の所有権分離で解消する（実在）。
- #1196　`src/constants/aiChatTools.ts` → `src/features/i18n/lib/language.ts`　AI チャットツール定数が i18n の言語解決を参照する legacy 依存。ai-chat Context 分離で解消する（実在）。
- #1196　`src/constants/aiChatTools.ts` → `src/features/i18n/messages.ts`　AI チャットツール定数が i18n のメッセージ型を参照する legacy 依存。ai-chat Context 分離で解消する（実在）。

### 逆流依存の判定

| 依存先                                                               | 件数 | 対応                                                                                               |
| -------------------------------------------------------------------- | ---: | -------------------------------------------------------------------------------------------------- |
| `src/features/ai-chat/components/OllamaErrorNotice.stories.tsx`      |    1 | 検証専用。製品コードでの利用を禁止し、共通テスト資産へ分離する。                                   |
| `src/features/ai-chat/lib/attachments.ts`                            |    1 | AI 固有の処理。AI Chat の契約または注入したポート経由に置き換える。                                |
| `src/features/ai-chat/lib/inferInterests.ts`                         |    1 | AI 固有の処理。AI Chat の契約または注入したポート経由に置き換える。                                |
| `src/features/ai-chat/lib/promptInjection.fixture.ts`                |    2 | 検証専用。製品コードでの利用を禁止し、共通テスト資産へ分離する。                                   |
| `src/features/ai-chat/lib/systemPromptPresets.ts`                    |    2 | AI 固有の処理。AI Chat の契約または注入したポート経由に置き換える。                                |
| `src/features/ai-chat/lib/untrustedSavedUrlData.ts`                  |    2 | AI 固有の処理。AI Chat の契約または注入したポート経由に置き換える。                                |
| `src/features/ai-chat/types.ts`                                      |    2 | AI 固有の処理。AI Chat の契約または注入したポート経由に置き換える。                                |
| `src/features/i18n/context/I18nProvider.tsx`                         |    1 | 翻訳機能は必要。メッセージ型・純粋な言語判定と UI 用フックを分離し、業務機能側への参照を解消する。 |
| `src/features/i18n/context/MemoryI18nProvider.tsx`                   |    1 | 検証専用。製品コードでの利用を禁止し、共通テスト資産へ分離する。                                   |
| `src/features/i18n/lib/language.ts`                                  |    7 | 翻訳機能は必要。メッセージ型・純粋な言語判定と UI 用フックを分離し、業務機能側への参照を解消する。 |
| `src/features/i18n/lib/useI18nText.ts`                               |   23 | 翻訳機能は必要。メッセージ型・純粋な言語判定と UI 用フックを分離し、業務機能側への参照を解消する。 |
| `src/features/i18n/messages.ts`                                      |    5 | 翻訳機能は必要。メッセージ型・純粋な言語判定と UI 用フックを分離し、業務機能側への参照を解消する。 |
| `src/features/navigation/components/ExtensionPageHeader.stories.tsx` |    1 | 検証専用。製品コードでの利用を禁止し、共通テスト資産へ分離する。                                   |
| `src/features/navigation/lib/pageNavigation.ts`                      |    2 | 遷移先を呼び出し元から渡す。共通部品からルーターの実装に依存させない。                             |
| `src/features/options/ImportExportSettings.stories.tsx`              |    1 | 検証専用。製品コードでの利用を禁止し、共通テスト資産へ分離する。                                   |
| `src/features/review-reminders/lib/reviewReminderSettings.ts`        |    4 | 通知の設定・スケジュール計算を Runtime の契約に移す。                                              |
| `src/features/review-reminders/lib/reviewSchedule.ts`                |    1 | 通知の設定・スケジュール計算を Runtime の契約に移す。                                              |

## 統合時の判断と残課題

- #1220 と #1226 のタブ起動処理は、失敗分類を維持しつつ狭い OpeningActions 契約を渡す。
- #1227 と #1232 の共通型は、Analytics からの公開型と Saved Tabs 側の書き込みポートを維持する。
- AI のツール実装は翻訳・集計の実装を直接 import する。必要な読み取りをポートとして composition で注入する。
- 読み取り DTO、ネットワーク設定値、日付や URL の処理は、依存先も含めて純粋性を検証する。現在の辺をそのまま一括許可しない。
- Backup の復元ではデータ移行、容量、検証を入力ポートに分ける。実ストアへのアクセスは所有権を限定したアダプターに残す。
- 例外の削減、依存違反の解消、統合状態での純粋性・モデル・ブラウザ検査を完了するまで承認できない。

## 実行証跡

- 仮統合の型検査、CI 契約（642 ファイル）、writer 台帳、依存監査、IndexedDB モデル（13 件）は成功。
- `arch:check` は exit 31。例外台帳・純粋性・依存制約の検査は 104 件中 100 件成功、4 件失敗。Backup 専用置換の許可と台帳の不一致、型アサーションの増減、抑制コメントの増加、Analytics ドメイン（1,287 行）の上限超過が残る。
- 仮統合の `quality:check` は失敗。8,287 件成功、6 件失敗、既存スキップ 1 件。上記 4 件に加え、Git 情報を必要とするベンチマーク検査 2 件がアーカイブで失敗した。同じツリーに検査用 Git 情報を付けた再検査で当該 20 件は成功。
- #1219 単体で 782 変異、スコア 94.50。仮統合では移行後の Backup の指定が外れ、Capture も再公開のみのファイルを検査していた。この状態での 499 変異・94.19 は根拠に採用しない。実装の所有先を解決し、Backup の式を AST で選択し、集約処理も含めて再測定した結果は 12 ファイル・916 変異・88.86。下限は 85 のまま。必須ファイルが欠ける旧レポートは拒否される。
- #1222 単体と仮統合の両方で、性能予算は 14 ケース各 3 回、計 42 サンプルで合格。Playwright のテスト数は 30 件。仮統合の Firefox も 29 件成功。
- #1232 の [Firefox Extension Smoke](https://github.com/haruto-yamada1/TABBIN/actions/runs/50605539818/job/156149911741) は Linux で全 29 件が成功した。一時 XPI と WebDriver を使用し、配布物の署名要件は維持した。通知保留中と配信後の比較は画面を前面化せずに行い、フォーカス復旧との混同を防ぐ。Chromium の共有シナリオ 7 ファイル 31 件もローカルで成功。
- 本表の集計対象は仮統合ツリー。測定の途中でテスト・文書・検査ツールを更新したが、先行測定 `c16dd98b` から製品の `src`、依存規則、Vitest の設定に差分はない。各検査は個別に実行した。Git 情報を付けた先行ツリーの `bun run test:coverage` は 8,289 件成功、台帳・純粋性の 4 件失敗、既存スキップ 1 件。統合後のカバレッジ合格とは判定しない。

## 再計測

検査対象の一時チェックアウトで以下を実行する。JSON の出力成功だけで合格と判定しない。

```sh
bun install --frozen-lockfile
node tools/legacy-tooling/arch-check.mjs --config .dependency-cruiser.cjs src --output-type json > /tmp/tabbin-graph.json
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs'
const {modules, summary} = JSON.parse(readFileSync('/tmp/tabbin-graph.json', 'utf8'))
const reverse = modules.filter(m => /^src\/(components|lib)\//.test(m.source)).flatMap(m => m.dependencies.filter(d => d.resolved.startsWith('src/features/')))
console.log({violations:summary.violations.length, reverse:reverse.length})
JS
bun run arch:check
bun run test:node src/lib/architecture/architectureExceptionBaseline.test.ts src/lib/architecture/innerLayerPurityGuard.test.ts
```
