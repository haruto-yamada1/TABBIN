# リリース手順

## バージョン更新

拡張機能のバージョンは `package.json` の `version` を authoritative source とする。
`wxt.config.ts` やバックアップコードに version literal を重複定義しない。
通常は [Release Please](https://github.com/googleapis/release-please-action) の Release PR が
`package.json` と `CHANGELOG.md` を更新する。`.release-please-manifest.json` は Release Please が
前回の版を知るための記録で、`package.json` との一致を
`tools/scripts/release-please-workflow.test.ts` で検査する。
manifest version との一致は従来どおり `bun run verify:app-version` で確認する。

## Release PR とタグ

### ブランチの責務

| 対象      | 役割                                                                                      |
| --------- | ----------------------------------------------------------------------------------------- |
| `develop` | 開発ブランチ。Release PR の base で、タグもここにある Release PR のマージ commit に付ける |
| `main`    | 公開した版の記録。`release/v<version>` の PR で反映し、Release Please は main を触らない  |

`develop` への push では、[Release Please workflow](../.github/workflows/release-please.yml) が
Release PR を作成・更新するだけで、タグも GitHub Release も作らない。
タグと GitHub Release は、本人が `publish` を手動実行したときだけ作る。ストアへの提出は行わない。

### commit と PR の件名

件名は `種類(範囲): 日本語の説明` の形にする（例: `fix(capture): 保存後の通知を直す`）。
形式に合わない件名は、バージョンにも CHANGELOG にも反映されない。

| 件名                                                   | 次の版   | CHANGELOG |
| ------------------------------------------------------ | -------- | --------- |
| `feat:`                                                | マイナー | 載る      |
| `fix:`                                                 | パッチ   | 載る      |
| `perf:` / `revert:`                                    | パッチ   | 載る      |
| `feat!:` など `!` 付き、本文の `BREAKING CHANGE: 説明` | メジャー | 載る      |
| `docs:` / `refactor:` / `test:` / `ci:` / `chore:` 等  | 変えない | 載らない  |

- 文書だけの変更は `docs:` にする。文書だけでは Release PR は作られない。
- スクワッシュマージでは、確定する件名を上の形式にする。commit が1つの PR では PR の題名ではなく
  commit の件名が入るため、マージ画面で確認する。
- `feat:` と `fix:` の PR はスクワッシュマージを勧める。マージコミットでは PR 内の各 commit と
  PR の題名が両方集計され、同じ変更が2行載ることがある。
- 集計は `develop` の履歴を新しい順に読み、前回のタグの commit で止まる。前回のリリースより前に作った
  commit をマージコミットで取り込むと、その commit は読まれない。PR の題名を上の形式にしておけば、
  マージコミットの本文から集計される。
- 版を指定したいときは、commit 本文の最後に `Release-As: 2.0.21` のように書く。

### 初回導入

1. Settings → Actions → General の **Allow GitHub Actions to create and approve pull requests** を有効にする。
   無効のままだと Release PR の作成に失敗する。タグやリリースは作られない。
2. 導入 PR を `develop` にマージすると、`2.0.20` のタグより後の commit だけを集計した Release PR ができる。
   起点は `release-please-config.json` の `bootstrap-sha` と既存の GitHub Release `2.0.20` で決まる。
3. Release PR の版と CHANGELOG を確認する。まだ出さない場合は、開いたままにしてよい。

### 通常のリリース

1. Release PR の版と CHANGELOG を確認する。`develop` が進むたびに自動で更新される。
2. Release PR の **Approve workflows to run** を押して CI を始める。`GITHUB_TOKEN` が作った PR の CI は
   [承認待ちで作られる](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)。
   更新のたびに承認が必要なので、リリースする直前にまとめて行う。
3. 必須チェックの成功後、本人が Release PR をマージする。
4. Actions → Release Please → Run workflow で、ブランチ `develop`、operation `publish` を選ぶ。
   マージ commit の `bun run release:zip` と成果物検査が成功すると、`2.1.0` 形式（`v` なし）のタグと GitHub Release ができる。
5. [GitHub Release への自動添付](#github-release-への自動添付)で説明する5点と実行サマリーの SHA-256 を確認する。
   `publish` するまで、次の Release PR は作られない。
6. タグの commit から `release/v<version>` を作り、`main` への PR を**マージコミット**でマージする。
7. ストアへの提出は、下の各ストアの手順で本人が行う。

長期間有効なトークンを置かないため、GitHub App や PAT ではなく `GITHUB_TOKEN` を使う。
この token で作った release は `on: release` の workflow を起動しない。同じ `publish` job 内で
Release Please の `release_created` / `tag_name` / `sha` と実際のタグを照合して添付する。

### 緊急修正

- `develop` をそのまま出せるなら、`fix:` の PR をマージして通常の手順で出す。
- 出せない変更が `develop` にあるなら、最新のタグからブランチを作って修正し、`package.json` と
  `.release-please-manifest.json` を次のパッチ版に、`CHANGELOG.md` に内容を手で書く。
  `bun run release:zip` の成功後、本人が `v` なしのタグと GitHub Release を作る。
  続けて `main` と `develop` の両方へ**マージコミット**で反映する。
  `develop` にタグの commit が含まれないと、Release Please は次の集計の起点を見つけられない。
- 反映後は、緊急修正より前から `develop` にある未公開の変更が集計から漏れる。
  `git log <緊急修正のタグ>..develop` と次の Release PR を照合し、版が違えば `Release-As` で指定する。
  漏れた項目は、Release PR をマージする直前にそのブランチの `CHANGELOG.md` へ補う。
  先に補うと、次の `develop` への push で上書きされる。

### 失敗時の復旧

| 状態                                              | 対応                                                                                                   |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Release PR の作成・更新に失敗した                 | 原因を直し、operation `release-pr` で再実行する。同じ PR が更新される                                  |
| `publish` が途中で失敗した                        | 下記の[添付失敗時の復旧](#添付失敗時の復旧)に従う。途中まで添付した場合は元の実行を使う                |
| `publish` 済みの状態で再実行した                  | 対象がないため何も作らずに終わる                                                                       |
| Release PR をマージしたが、`publish` 前に中止する | マージを取り消す PR を `develop` にマージし、元の Release PR から `autorelease: pending` ラベルを外す  |
| `publish` 後に問題が見つかった                    | タグと Release を消したり付け直したりしない。`fix:` を入れて次の版を出す                               |
| 次の Release PR が作られない                      | マージ済み Release PR に `autorelease: pending` が残っていないか確認し、`publish` か上の中止手順を行う |

自動化を止めるときは Actions 画面で Release Please workflow を無効にする。その間は `package.json`、
`.release-please-manifest.json`、`CHANGELOG.md` を手で更新し、従来どおりタグを付ける。

## 事前チェック

配布前に clean な checkout で品質、ビルド、主要 E2E を確認します。
Node / Bun は `.node-version` / `.bun-version` に合わせ、依存関係を frozen install
してください。ブラウザと geckodriver の準備は初回に行います。

```bash
bun install --frozen-lockfile
bunx playwright install chromium firefox
```

`geckodriver` を PATH に置くか `GECKODRIVER_PATH` に実行ファイルを指定します。
CI の Firefox job は checksum 検証付きの geckodriver v0.37.1 を使っています。
Firefox を自動検出できない環境では `FIREFOX_EXECUTABLE_PATH` を指定します。
Playwright の Firefox を使う場合は次のように設定できます。

```bash
export FIREFOX_EXECUTABLE_PATH="$(bun -e 'import { firefox } from "@playwright/test"; console.log(firefox.executablePath())')"
```

準備後に実行します。

```bash
bun run release:check
```

このコマンドは以下の流れで実行されます：

1. `git diff --exit-code` — tracked file に未 stage の変更がないこと（clean checkout の確認）
2. `bun run verify:firefox-smoke-environment` — Firefox と geckodriver の実行環境を確認
3. `bun run verify:dependency-licenses` — 依存ライセンスのレビュー記録と manifest を検証
4. `bun run security:audit` — node-forge backport の再評価期限と実 RSA probe を検証し、全依存の High / Critical を監査
5. `bun run academy:check` — Academy の catalog・scenario・日英表示・実 JSX target・素材を検証
6. `bun run quality:check` — フォーマット、lint、テスト、重複チェックなど
7. `bun run build` — Chrome 拡張機能のビルド
8. `bun run build:firefox` — Firefox 拡張機能のビルド
9. `bun run verify:third-party-licenses` — 両 build に third-party ライセンス表示と対応 source が含まれることを検証
10. `bun run verify:production-logging` — production build から console / debugger が除去済みであること
11. `bun run verify:app-version` — 生成された manifest version が package.json と一致することを確認
12. `bun run verify:persistence-release-compatibility` — 生成された artifact の Persistence v2 compatibility metadata を検証
13. `bun run verify:production-network-policy` — 生成された manifest の host / CSP / permission 契約を検証
14. `bun run verify:firefox-artifact` — Firefox artifact が Firefox shipping contract (manifest_v2, CSP, browser_specific_settings, required artifacts) を満たすことを検証
15. `bun run academy:check .output/chrome-mv3 .output/firefox-mv2` — 生成された両 artifact の Academy 素材と target を検証
16. `bun run verify:firefox-source` — production source に `chrome-extension://` literal や Chrome 専用 API 呼び出しが混入していないことを検証。詳細は [Firefox extension smoke test](testing/firefox-smoke.md) を参照
17. `bun run release:e2e` — Chrome の主要ユーザーフロー、Academy E2E、Firefox の IndexedDB smoke と link capture、公開済み Chrome artifact からの更新検証を実行
18. `git diff --exit-code` — build が tracked file を変更していないこと（clean checkout の再確認）

### リリース直前の依存脆弱性監査

`release:check` は build 前に毎回 `security:audit` を実行します。
`release:zip` もこの gate を経由するため、失敗すると ZIP 生成へ進みません。
過去の CI 成功、Renovate の更新 PR、定期監査は直前の監査の代わりになりません。

- `verify:security-audit-policy` が node-forge の固定 Git snapshot と lockfile の全解決・
  patch map / 本文の digest を照合し、再評価記録が承認履歴と一致することを検証します。
  不正・欠落・期限切れ・日付だけの延長は理由とともに失敗します。
- `verify:node-forge-backport` が実 RSA 署名の正常系と不正 ASN.1 の拒否を検証します。
- `run-security-audit.ts` が `bun audit --json` の全依存の応答を検証し、High / Critical が
  1件でもあれば配布を止めます。

監査結果と個別判定はログに残します。
監査サービスの障害、通信・認証エラー、lockfile の欠落、Bun の起動失敗も
**audit unavailable としてリリース失敗**です。warn-only、skip、過去の結果への
fallback はありません。表示された失敗段階と Bun の診断を確認し、復旧・修正後に
`release:check` 全体を再実行してください。

#### picomatch の期限付き例外

[GitHub Advisory](https://github.com/advisories/GHSA-fc5q-39xc-vjpf) は 2026-11-18 15:38 UTC に
正式に撤回されました。更新済み lockfile をレジストリで監査し、指摘が返らないことを確認して、
[PR #1080](https://github.com/haruto-yamada1/TABBIN/pull/1080) の期限付き例外を廃止しました。
同じ advisory が再度返った場合も High / Critical は配布を止めます。製品への picomatch 混入は
build / artifact 検証で拒否します。

期限付き backport の管理と Renovate での修正手順は
[依存更新ポリシー](maintenance/dependency-updates.md#vulnerability-response)を参照してください。

### 配布前の E2E

`release:e2e` は次を順に実行し、いずれかが失敗すれば `release:check` と
`release:zip` を失敗させます。ブラウザや geckodriver が不足していても成功扱いにしません。

| コマンド                                   | 検証する導線                                                                                                                                                                      |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run e2e:release`                      | Chrome 拡張の toolbar 保存 → reload → 検索 → 開く → 既定の保存データ削除が reload 後も維持されること。既存の Backup V2 Export → データを空にする → 実 Import UI → reload 後の復元 |
| `bun run academy:e2e`                      | Chromium で Academy 全章の日英表示、動画、操作練習、axe、キーボード、中断 / 再開 / 復習を検証                                                                                     |
| `bun run test:firefox:indexeddb-smoke`     | Firefox の native IndexedDB fresh / restart / read / write / recovery / Backup V2。旧 storage metadata に依存しないこと                                                           |
| `bun run test:firefox:link-capture`        | Firefox native のリンクキャプチャ。権限ダイアログの拒否 / 許可、キー＋クリック保存、矩形選択、元タブの維持を検証                                                                  |
| `bun run test:production-artifact-upgrade` | Chrome Web Store の公開済み CRX → 現行 build の更新。同じ profile での IndexedDB / 設定 / お気に入り / メモ / AI 履歴 / Backup V2 の保持と再起動                                  |

Chrome は `playwright.release.config.ts` で `@release-saved-tabs`、
`@release-backup-v2`、`@release-expiry-recovery` の必須テストを選びます。専用 reporter が必須タグの欠落、skip、
期待失敗、retry を検出して非ゼロ終了にします。`test.only` も禁止します。
Chrome は build を作り直し、各テスト専用 profile とローカル fixture を使います。
Firefox は既存の smoke 用 artifact コピーと一時 profile を使うため、実ユーザーデータや
配布用 manifest を書き換えません。Firefox の画面全体の E2E はこの gate の対象外です。

公開済み Chrome artifact の更新検証は `tools/release/published-artifacts.json` の version と
SHA-256 で固定します。download、checksum、artifact metadata、Persistence compatibility の
いずれかが失敗した場合は release を失敗させ、skip や過去 artifact への fallback は行いません。
Firefox は公開済み artifact が存在しないため対象外とし、理由と follow-up を
[配布済み artifact からの更新検証](testing/published-artifact-upgrade.md) に記録しています。

通常 PR CI の検査範囲と `quality:check` は維持します。全 E2E は `bun run e2e`、
Firefox startup / UI smoke は従来どおり manual workflow で確認します。
配布前の主要テストだけを再実行するときは `bun run release:e2e` を使えますが、
最終配布には `release:check` / `release:zip` 全体の成功が必要です。
Chrome 失敗時の screenshot / trace は `test-results/` に残ります。

## 独立ビルドの再現性（手動検証）

リリース前に `bun run release:reproducibility --ref <commit-sha>` で同一 SHA の
Chrome / Firefox を独立した checkout で二回ビルドできます。ZIP byte 一致と展開後の
内容一致を分けて記録します。実行条件、許容基準、SBOM / Provenance との対応は
[ビルドの再現性](testing/build-reproducibility.md)を参照してください。
初期運用は手動の観測で、既存 release gate と配布手順を維持します。

## Persistence v2 compatibility check

Issue #729 の cutover release 以降は、Store へのアップロード前に
[Persistence v2 緊急対応 runbook](runbooks/persistence-v2-emergency.md) の
compatibility policy を適用します。

- [ ] Chrome / Firefox artifact に `persistence-release.json` が含まれる
- [ ] `persistenceGeneration` と IndexedDB `databaseVersion` が意図した値である
- [ ] `minimumCompatibleAppVersion` が現在の downgrade 境界を表す
- [ ] `destructiveSchemaChange` の判断と recovery strategy を記録した
- [ ] `queryWriteContractCompatible` と `databaseDowngradeCompatible` を確認した
- [ ] migration / integrity / Backup V2 export fixtures が成功した
- [ ] rollback candidate がある場合、配布済み artifact と比較 verifier を実行した

```bash
bun run verify:persistence-release-compatibility -- \
  --deployed-dir <deployed-unpacked-extension> \
  --candidate-dir <candidate-unpacked-extension>
```

metadata が欠落・不正な artifact、pre-IDB runtime、現在の generation / DB version と
互換性のない artifact は配布しません。過去の git tag は互換性の証明ではありません。
互換性を証明できない障害対応は rollback ではなく `read-only-emergency` と
forward-fix を使用します。

## ZIP 生成

Firefox の提出用 sources ZIP は `wxt.config.ts` の `zip.includeSources`
で収録対象を明示します。`src/`、ビルド設定、`package.json`、`bun.lock`、
`.node-version`、`.bun-version` と README / privacy 文書を含めます。
隠し runtime version ファイルのため `zip.dotSources` を有効にし、
ソース内の隠しファイルと WXT 既定の test / spec / node_modules を除外します。
coverage、診断 artifact、worktree、個人用設定は提出対象に含めません。
ビルドに必要な入力を追加した際は allowlist と
`tools/scripts/wxt-build-contract.test.ts` の再現テストも更新してください。

品質確認とビルドが通ったら、ZIP を作成します。

```bash
bun run release:zip
```

このコマンドは以下の流れで実行されます：

1. `bun run release:check` — 上記の事前チェック
2. `bun run zip` — Chrome 用 ZIP 生成
3. `bun run zip:firefox` — Firefox 用 ZIP 生成
4. `bun run verify:third-party-license-zips` — Chrome / Firefox / source ZIP にライセンス表示と対応 source が含まれることを検証
5. `bun run academy:check .output/*-chrome.zip .output/*-firefox.zip` — ZIP 内の Academy 素材と target を検証
6. `bun run release:provenance` — ビルドメタデータと SBOM の生成

## Provenance / SBOM

`bun run release:zip` の完了後、`.output/` に以下のファイルが生成されます。

- `{appName}-{version}-build-metadata.json` — git SHA、runtime version、lockfile checksum、ZIP checksum などのビルド provenance
- `{appName}-{version}-sbom.cdx.json` — CycloneDX 1.6 形式の依存関係 SBOM

これらのファイルは、配布 ZIP がどのソース状態・依存関係・runtime から生成されたかを後から追跡するために使います。ZIP ファイルと同じリリース単位で保存し、Store アップロード時にはメタデータ内の checksum を参照してください。

### 採用した SBOM 形式とツール

- 形式: CycloneDX 1.6 (JSON)
- ライブラリ: `@cyclonedx/cyclonedx-library`
- データソース: `bun.lock` と `node_modules/<pkg>/package.json`

Bun エコシステムに標準の SBOM 生成ツールがないため、`bun.lock` を直接読み取って依存関係名・バージョン・integrity hash・ライセンスを SBOM 化しています。これにより、npm 用 lockfile への変換や別ツールへの依存を避け、Bun の実際の解決状態をそのまま記録します。

### メタデータに含まないもの

以下は provenance 情報に含めません。

- 絶対パスやマシン名・ユーザー名などのローカル環境情報
- 認証情報やトークン
- 開発用の内部パス

## Chrome ウェブストアへの公開

承認付きの自動アップロードと審査提出は
[Chrome Web Store への承認付き配布](runbooks/chrome-web-store.md)を参照してください。
初回設定の前や成果物付きの GitHub Release がない場合は、次の手順で手動提出します。

自動化から手動提出に切り替える場合は、先に
[手動公開への切り替え](runbooks/chrome-web-store.md#手動公開への切り替え)に従い、
実行中のワークフローと二重提出がないことを確認してください。
手順1と2では `.output` の代わりに、同じ GitHub Release の ZIP と metadata を使います。

1. `bun run release:zip` で生成された `.output/*.zip` を用意します
2. `.output/tabbin-{version}-build-metadata.json` に記録された Chrome ZIP の SHA-256 を確認します
3. [Chrome ウェブストア デベロッパーダッシュボード](https://chrome.google.com/webstore/devconsole) にアクセスします
4. 該当の拡張機能を選択し、「新しいパッケージをアップロード」から ZIP をアップロードします
5. ストアの掲載情報を確認し、必要に応じて更新します（[掲載資料と手順](store-listing/README.md)）
6. 審査を送信します

## Firefox アドオンへの公開

1. `bun run release:zip` で生成された `.output/*.zip` を用意します
2. `.output/tabbin-{version}-build-metadata.json` に記録された Firefox ZIP の SHA-256 を確認します
3. [Firefox Add-on Developer Hub](https://addons.mozilla.org/ja/developers/) にアクセスします
4. 該当のアドオンを選択し、新しいバージョンをアップロードします
5. 必要に応じてソースコードをアップロードします
6. 審査を送信します

## GitHub Release への自動添付

対象は `haruto-yamada1/TABBIN` の保護された `develop` で手動実行した `publish` だけ。
`develop` のブランチ保護を維持し、公開中は他の Release PR をマージしたりタグ・ラベルを変更したりしない。
この手順で完了するのは GitHub 上の配布物の登録まで。ストアへの提出、審査、公開は各ストアで別途確認し、本人が承認する。

1. `candidate` が `autorelease: pending` のマージ済み Release PR を特定し、マージ commit が実行時の
   `develop` に含まれることを確認する。0件なら何もしない。複数なら停止する。
2. 読み取り専用の `build` がその SHA を clean checkout し、指定版の Node / Bun と frozen install で
   `release:zip` を実行する。失敗・スキップ時は公開しない。以下の5点だけを Actions artifact にまとめる。
   現行のライセンス検査は Firefox の sources ZIP も必須とする。

   - `tabbin-{version}-chrome.zip`
   - `tabbin-{version}-firefox.zip`
   - `tabbin-{version}-sources.zip`
   - `tabbin-{version}-build-metadata.json`
   - `tabbin-{version}-sbom.cdx.json`

   両 manifest とソースの版、metadata の SHA・ZIP ハッシュ・lockfile、CycloneDX 1.6 の版と commit を照合する。
   ZIP の中身と JSON は、秘密鍵・代表的なトークン形式、ブラウザの履歴・プロファイルやバックアップ等の
   ファイル名も検査する。すべての機密情報を検出できる保証はないため、ソースに利用者データを含めない。

3. `publish` は同じ実行の artifact ID を使い、ファイル名と SHA-256 の組をビルド時の値と照合する。
   Release PR を再確認してタグを作成し、タグが検証済み SHA を指す正式な Release にだけ添付する。
   既存の全 asset を先に確認し、同名で GitHub の digest が一致すれば送信を省く。
   添付後にタグと5点を再確認する。Actions の実行サマリーにある値と、ダウンロード後の
   `shasum -a 256 tabbin-*` の結果を空の作業ディレクトリで比較する。

### 添付失敗時の復旧

- ビルド失敗時は原因を確認する。変更が必要なら修正をレビューし、公開対象の commit を決め直す。
- タグと Release の作成後に通信が切れた場合は、元の Actions 実行の **Re-run failed jobs** で
  `publish` を再実行する。元の artifact（保持期間14日）から不足分だけを送る。
  **Re-run all jobs** や新しい手動実行では元のファイルを復元できない。再ビルドで時刻・SBOM の UUID が変わる。
- タグしかない、SHA が異なる、asset が重複・不完全・想定外、digest が欠落・不一致、HTTP 422、
  artifact 期限切れの場合は作業を止める。タグの参照先、元の実行ログ・artifact、Release の asset 一覧を照合する。
  タグや asset の削除・上書きは行わない。元の成果物を確認できなければ次の版で出し直す。
- Release Please のラベル更新だけが失敗した場合は、添付完了と対象 PR を確認後、本人が
  `autorelease: pending` を `autorelease: tagged` に変更する。

## 注意事項

- `release:check` は通常の開発サイクルでは使用せず、配布前の最終確認に使います
- `bun run release:zip` をパスしない ZIP は配布しないでください
- Persistence v2 compatibility checklist を満たさない ZIP は配布しないでください
- checksum は artifact の安全性そのものを保証するものではなく、配布物の同一性・追跡性を保つためのものです
