# Dependency update policy

TABBIN は Renovate で dependency update を検知し、CI と手動 review を経て merge する。
CI success や vulnerability warning がないことだけを安全性の保証にしない。

## Local dependency cooldown

通常のローカル更新では、公開から7日以上たった npm 版を対象にする。
ncu は `.ncurc.json` の cooldown で候補を絞る。Bun は `bunfig.toml` の
`install.minimumReleaseAge = 604800`（秒）と空の除外リストを使い、新しく解決する
直接依存・間接依存の両方を検査する。既存 lockfile の再現には `bun install --frozen-lockfile` を使う。

### 通常更新の範囲

| 対象                                              | 扱い                                                                                                                                                                                                                          |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 既存の直接依存・開発依存・optional 依存           | 安定版を、現在の単純な `^` または `~` の範囲内で同じ major の上位版へ更新する。範囲記号を保持する。                                                                                                                           |
| ライセンス審査で保留中の依存                      | [ローカル更新ポリシー](../../tools/scripts/local-dependency-policy.ts) の保留理由に従う。保留の解除には個別審査が必要。                                                                                                       |
| exact pin                                         | manifest の宣言から判定し、手動審査に回す。ルートの TypeScript、ローカル ncu、legacy tooling が該当する。                                                                                                                     |
| Node の型定義                                     | `.node-version` と `@types/node` の major を既存のツールチェーン検証で照合する。                                                                                                                                              |
| override・patch                                   | manifest の `overrides` と `patchedDependencies` から対象を判定する。PostCSS のような直接依存と override の組、Stryker のような patch と対応パッケージは個別審査に回す。node-forge は既存のリリースポリシーに従う。           |
| 一緒に更新するツール                              | Vitest、Playwright、Storybook など、同じ版を使うグループは全体で整合する場合だけ候補になる。Oxlint と `oxlint-tsgolint` は npm の peer range を確認する個別審査に回す。                                                       |
| major・依存の追加や削除・override や patch の変更 | 設計担当と本人が影響と検証を確認する。Renovate が提案した High / Critical の修正版への更新だけは[待機の例外手順](#セキュリティ更新の待機の例外手順)に従い、毎回の承認は不要。patch には既存のセキュリティレビューも適用する。 |

`deps:check` と `deps:update` は同じポリシーと候補計算を使う。その場で適用できる候補だけを
表示し、保留の理由は候補と区別して案内する。ncu のローカル固定版で候補を取得し、
変更後の manifest を検証してから書き込む。生の `ncu --upgrade` はこの手順に含めない。
`deps:verify` は専用 worktree の HEAD を基準に manifest の通常更新範囲を確認する。
手編集にも同じ検証を適用する。Renovate の PR や個別承認済み更新には各経路のレビューと CI を適用する。

### tabbin の実行手順

最新の比較元から依存更新専用 worktree を切り、`git status --short` が空であることを確認する。
実行中は同じ worktree を別セッションから更新しない。

1. `bun run deps:check` で更新候補を確認する。候補の release notes、公開元、ライセンス、
   lifecycle scripts と既知の互換性情報を確認する。個別判断が必要な候補は設計担当へ引き継ぐ。
2. `bun run deps:update` で候補を manifest に適用する。候補がなければ書き込みは発生しない。
   手編集が必要なら既存の宣言の範囲で行い、`git diff -- package.json` で確認する。
   legacy tooling はルートから以下を実行する。現行の全宣言は exact pin のため通常候補はない。

   ```sh
   bun run deps:check -- --packageFile tools/legacy-tooling/package.json --configFilePath .
   bun run deps:update -- --packageFile tools/legacy-tooling/package.json --configFilePath .
   ```

3. `bun run deps:verify` と `bun run verify:toolchain-versions` を実行する。範囲違反や
   不整合があれば install 前に止める。専用 worktree の変更が今回の作業だけであることを確認して復旧する。
4. `bun run deps:install` で、検証済みの manifest に対して `bun install` を実行し lockfile を更新する。
   manifest の更新がなければ解決は起動しない。Bun の peer 警告も失敗として扱い、復元する。
   通常更新にはこの復元付きコマンドを使う。生の `bun install` も権限上は実行できる。
5. `git diff -- package.json tools/legacy-tooling/package.json bun.lock` で解決差分を確認し、
   `bun run verify:dependency-licenses`、`bun run security:audit`、`bun run quality:check`、
   `bun run test:coverage` を順次実行する。peer 警告や予期しない推移依存の変更があれば止める。
6. 差分のある対象ファイルだけを個別に stage する。ルート更新は
   `git add -- package.json`、legacy tooling の差分がある場合は
   `git add -- tools/legacy-tooling/package.json` を使う。lockfile は `git add -- bun.lock` で stage する。
   `git diff --cached` と検査結果を設計担当に渡す。設計担当は下記の resolved dependency review と
   `bun run release:check` を実施してから commit する。

### 待機と復旧

Bun が公開直後の版を解決できない場合は、該当版の npm 公開日時から7日が過ぎるまで作業を止める。
例えば node-forge 1.6.0 の公開は 2026-12-29 00:21:49.292 UTC で、再開できるのは
2027-01-05 00:21:49.292 UTC 以降。待機が明けるまで再実行せず、cooldown、Bun の設定、
除外リストを変更しない。High / Critical のセキュリティ更新だけは
[待機の例外手順](#セキュリティ更新の待機の例外手順) を使える。原因が特定できない解決エラーは、公開日時と Bun の診断を確認する。

install が失敗すると、対象 manifest と lockfile を更新開始前の状態へ復元する。
実行中に HEAD、対象ファイルの index、manifest のいずれかが変わった場合は、差分を残して停止する。
強制終了などで復元が完了しなかった場合、まずプロセスの終了と `git status --short` を確認する。
開始時に clean だった専用 worktree で、対象3パスに他者の変更や stage 済み差分がない場合だけ、
`git restore -- package.json tools/legacy-tooling/package.json bun.lock` で今回の差分を戻す。
対象外の差分や競合があれば、その内容を設計担当に渡す。復旧後も、インストール済みの環境は
成功結果として扱わず、再開できる時点で必要な場合に frozen install で基準を再現する。

### 公開前の依存レビュー

設計担当は CI と同じ Bun resolved dependency review を実行する。同じ完全な commit SHA から
比較元 lock と patch 本文を取得する。

```sh
dependency_base_sha="$(git rev-parse origin/develop)"
git show "$dependency_base_sha:bun.lock" > /tmp/tabbin-base-bun.lock
BASE_LOCK=/tmp/tabbin-base-bun.lock BASE_SHA="$dependency_base_sha" \
  bun tools/scripts/run-dependency-review.ts
```

advisory と直接・間接依存の license を検査する。GitHub API の認証が必要な環境では既存の認証情報を使い、
token をログやファイルへ出力しない。ローカルの監査・配布物のライセンス検証とあわせて実施する。
Renovate は別経路としてマニフェストと lockfile の PR を提案する。通常の npm 更新の14日待機と
Dashboard 承認は [Renovate の責務](#renovate-の責務) に従う。

参照 [Bun minimum release age](https://bun.com/docs/pm/cli/install#minimum-release-age)、
[npm-check-updates cooldown](https://github.com/raineorshine/npm-check-updates/blob/v23.1.1/README.md#cooldown)。

### セキュリティ更新の待機の例外手順

通常更新の7日待機は変えず、公開済みの High / Critical の勧告を直す更新だけ待機を緩める
（2027-01-01 決定、対象の深刻度と lockfile の置き場所は 2027-01-02 決定、Issue #1290）。

この手順を使うのに、毎回の承認は不要（2027-01-02 決定）。下の表の範囲に収まる限り、担当者は
本人の確認を待たずに lockfile を更新し、Renovate ブランチへ push する。範囲はコマンドが検査し、
使った記録は手順5で PR に残す。PR のレビューと手動マージは、ほかの依存更新と同じ。

Medium 以下（Low と深刻度不明を含む）の勧告には、この手順を使えない。修正版と採用済みの版が
公開から7日を過ぎるまで待ち、その後に Renovate の PR の rebase/retry で lockfile を作り直す。

Renovate はセキュリティ更新を待機なしで提案する（`vulnerabilityAlerts` に
`minimumReleaseAge` を設定しない）。一方、lockfile は Bun が `bunfig.toml` の7日待機で解決する。
このため、次のどちらかに当たると Renovate は `bun.lock` を更新できず、
PR に `Artifact update problem` を表示し、CI は `bun install --frozen-lockfile` で失敗する。

- 修正版の公開から7日たっていない。
- lockfile にある採用済みの別の依存が、まだ公開から7日以内にある。Bun 1.3.14 は
  `overrides` が変わると、採用済みの版にも待機を適用する（#1254、#1255 の原因）。

Renovate には Bun の待機をセキュリティ更新だけ外す設定がないため、High / Critical の場合の lockfile は次の手順で更新する。

1. Renovate の PR ブランチ（manifest に修正版が入り、`bun.lock` は更新前のもの）を専用 worktree に取り出す。
   ブランチが古くてコマンドがない場合は、commit を足す前に rebase/retry で作り直す。
2. `.bun-version` の Bun で、対象を1件だけ指定して実行する。

   ```sh
   bun run deps:security-lock -- --advisory GHSA-xxxx-xxxx-xxxx --package <name> --version <version>
   ```

3. `git diff -- bun.lock` を確認し、通常設定のまま `bun install --frozen-lockfile`、
   `bun run verify:dependency-licenses`、`bun run security:audit`、品質ゲートを実行する。
4. `bun.lock` は、その Renovate ブランチに新しい commit として足して push する。
   別のブランチや PR は作らない。
5. コマンドが出力した JSON を PR のコメントに載せる（Renovate は PR 本文を書き換えることがある）。
   例外にした版、公開日時、待機が明ける日時が残る。

Renovate の commit は amend しない。commit を足したブランチは、Renovate が以後の更新を止める。
rebase/retry を選ぶと足した commit は捨てられるため、衝突などで作り直した場合はこの手順をやり直す。

例外の範囲と期限はコマンドが強制する。

| 項目 | 内容                                                                                                                                                 |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 対象 | 深刻度が High / Critical の勧告だけ。GitHub の審査済みで取り下げられていない勧告が、lockfile の版に該当し、指定した版で直る場合に限る。              |
| 範囲 | 待機で実際に止まった依存のうち、指定した版と、lockfile にある採用済みの版だけ。待機中の新しい依存や別の版が必要なら、`bun.lock` を変えずに失敗する。 |
| 期限 | その1回の解決だけ。除外は一時ディレクトリの設定に書いて破棄し、`bunfig.toml` と除外リストは変えない。後の版や次の更新には引き継がない。              |

指定した版を解決できても、別の依存の下などに勧告の脆弱範囲の版が残る場合は、`bun.lock` を変えずに失敗する。

コマンドが失敗した場合は待機設定を手で緩めず、原因と必要な判断を本人に報告する。
Bun 本体の更新は `bun.lock` の解決を伴わないため、この手順を使わない。
[Runtime toolchain updates](#runtime-toolchain-updates) に従い、独立した PR で判断する。

参照 [Renovate のセキュリティ更新と待機](https://docs.renovatebot.com/key-concepts/minimum-release-age/#what-happens-to-security-updates)、
[Renovate ブランチを編集した場合](https://docs.renovatebot.com/updating-rebasing/)。

### 緊急セキュリティ更新（2026-12-01、PR #1216）

- [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)
  （Critical、CVE-2026-137199）により、ESLint / Execa の推移依存
  `cross-spawn@7.0.6` が既存の監査で拒否された。
- [修正版 7.1.0](https://github.com/moxystudio/node-cross-spawn/releases/tag/v7.1.0)
  は2026-11-28公開で7日待機期間内だが、Criticalの解消を優先する今回限りの
  版限定の緊急採用とする。通常の待機設定、除外リスト、監査の閾値、
  lifecycle script の信頼設定は変更しない。
- CI上の npm registry exact-version metadata で integrity と3件の依存宣言が
  従来と同一であることを確認。通常の Bun 新規解決は待機期間で拒否されたため、
  override と該当 lock resolution のみを更新し、frozen install、
  dependency review、security audit および通常の品質ゲートで検証する。
- Windows の batch file 引数処理が変更されるため、Windows 開発環境での
  lint / tooling の実動作も確認対象とする。今後の版に待機免除を継承しない。

## Renovate の責務

- `bun` と `github-actions` の version / lockfile update と PR 作成
- Dependency Dashboard で pending、approval、vulnerability、abandonment を可視化
- 通常 update は月曜 06:00 前（Asia/Tokyo）、npm release から14日待機
- major と TypeScript は Dashboard 承認後に PR 作成
- `rangeStrategy: pin` の初回 exact-version migration は専用 group として承認する
- automerge は patch、minor、major、security、Actions のすべてで禁止

breaking change に伴う application migration と実動作確認は人間または coding agent が
担当する。Renovate branch の rebase は Renovate だけが担当し、
`update-pr-branches.yml` は Renovate PR を更新しない。

## Review checklist

### TypeScript / test tool compatibility (2026-10-05)

- ルートの `typescript@7.0.2` を型検査と自前の AST 解析に使う。
  `compile` は `node node_modules/typescript/bin/tsc --noEmit` を明示する。
  `@typescript/native` alias は不要になった。
- 自前の解析は `tools/typescript/native-parser.mjs` の仮想プロジェクトを使う。
  構文エラーを拒否し、実 filesystem への fallback を許可しない。
  BOM / Unicode の UTF-16 位置と AST の親子関係を回帰テストで保護する。
  使用する `unstable/*` API が安定化するまで compiler version を exact pin する。
  同期 API を使う検証コマンドは、既存 runtime 契約の Node 24 で実行する。
- 旧 Compiler API を要求する外部 lint / dependency-cruiser は
  `tools/legacy-tooling` private workspace の `typescript@6.0.3` に隔離する。
  Bun の isolated linker を `bunfig.toml` で固定し、peer context を混在させない。
  dependency-cruiser は TypeScript peer を宣言していないため、専用 CLI adapter が
  同パッケージの import だけを旧 API に解決する。元の CLI、全ルール、
  type-only dependency の検出、診断、exit code を保持する。
- Storybook 10.6.1 の Vitest addon の peer range は Vitest 3 / 4 / 5。
  Vitest 関連 package は 5.0.3 に揃える。
  Vitest 5 は inline project が root config を既定で継承するため、
  `isolate: true` を明示してファイル間の module / mock 汚染を防ぐ。
  `clearMocks` の新しい既定値 `true` は維持する。
  Storybook の Vitest plugin が preview annotation を自動設定するため、
  ブラウザー用 `setupFiles` に Vite / WXT の Node 設定を読み込ませない。
- Motion 14 は公開 upgrade guide 上で breaking change がない。
  `@streamdown/code` 2 は Shiki 4 と Node 20 以上を要求するため、
  Node 24 / Shiki 4 の構成で実 plugin の強調表示と再描画を検証する。
- Node / Bun の runtime contract は維持し、`@types/node` は Node 24 系の最新版に揃える。
- Oxlint 1.79 以降で `react/react-compiler` が個別 rule に分割されたため、
  従来の native compiler rule の無効設定を各 rule に移す。
  既存の `react-hooks-compiler/*`（公式 ESLint plugin）の error 設定は維持する。
  新しい style rule は個別 const 宣言と arrow / function 宣言という既存規約に合わせる。

参照: [TypeScript 7 の併用方針](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-60)、
[Oxlint の rule 分割](https://github.com/oxc-project/oxc/pull/25500)、
[Vitest 5 migration guide](https://main.vitest.dev/guide/migration/)、
[Motion upgrade guide](https://motion.dev/docs/upgrade-guide)、
[@streamdown/code 2 release](https://github.com/vercel/streamdown/releases/tag/%40streamdown%2Fcode%402.0.0)。

### Oxlint と型解析

- Oxlint と `oxlint-tsgolint` は npm の peer range と7日の待機期間を確認して同時に更新する。
  `bunx oxlint --print-config` でカテゴリが有効にするルールと明示的な `off`、
  override の順序を確認する。実ファイルへの適用は [DDD ガードの fixture](../architecture/ddd.md#oxlint-と-dependency-cruiser-による機械的ガード) で確認する。
- React Compiler の診断には `react-hooks-compiler/*` を使う。重複する Oxlint ネイティブの
  `react/*` は無効にする。切り替え時は既存コードと違反 fixture の両方で診断と実行時間を比較する。
- `strict-boolean-expressions` と `strict-void-return` は DDD の domain / application の
  本番コードで適用する。空文字列、欠損値、`false` の扱いを明示して既存の挙動を保つ。
  一部の値オブジェクト・ユーティリティ・定数の単体テストでは `no-unsafe-*` と
  `vitest/no-conditional-in-test` を追加で適用する。
- `vitest/no-conditional-tests` はテストの宣言自体が実行条件で変わる問題を、
  `vitest/no-conditional-in-test` はテスト本体で期待値やアサーションが飛ばされる問題を検出する。
  `vitest/require-awaited-expect-poll` は Vitest の poll を対象とし、Playwright の poll は
  既存の Playwright ルールで確認する。
- Promise の結果を処理するときは、失敗を扱う範囲を明示する。成功後の処理が投げた例外を
  元のリクエストの失敗と区別する場合は、元の Promise の `await` を `try` に入れ、
  成功後の処理はその外で実行する。

### Local refresh (2026-10-29)

- `deps:check` / `deps:update` の7日 cooldown を適用し、React 19.3.1、
  Radix UI、AI SDK 7.0.148、Vitest 5.0.5、Storybook 10.6.3、
  Playwright 1.64.1 などを更新した。PostCSS の override も 8.5.31 に揃える。
- Node 24 / Bun 1.3.14、ルート TypeScript 7.0.2 と legacy tooling の
  TypeScript 6.0.3 は維持する。`@types/node` は24系の 24.19.2 を採用する。
- `@axe-core/playwright` は 4.13.0、`web-ext` は 10.7.0 の更新前の宣言と
  lockfile 解決を保持し、更新を保留する。新版を含む直接・間接依存の6件が
  MPL-2.0 単独のため、既存の
  [依存レビュー方針](dependency-review.md#policy) が拒否する。許可リストと検査は
  維持し、採用方針の個別見直しなしに新版へ進めない。
- [Resolvers 6](https://github.com/react-hook-form/resolvers/releases/tag/v6.0.0)
  の破壊変更は Effect v4 向けで、使用中の Zod resolver の移行は不要。
  Radix の optional props に合わせ、Button は `asChild={undefined}` を許容する。
- [Playwright 1.64](https://playwright.dev/docs/release-notes#version-164)
  は device descriptor の `screen` を反映する。対応する Chromium を取得し、
  拡張機能 E2E で検証する。
- `@ai-sdk/provider-utils@5.0.65` の欠落した Apache notice は、npm provenance の
  commit と integrity に結び付けた原文を `tools/licenses/reviewed/` に保存する。
  nested MIT と完全な Apache terms の同梱も維持する。
- React Doctor 0.9.18 と同梱 plugin の LICENSE は承認済み SHA-256 と同一。
  旧版の Bun store が残り identity 検査に失敗する場合は、`node_modules` を退避し、
  `bun install --frozen-lockfile` でクリーンに再作成する。検査を無効化しない。

### CI

- `bun install --frozen-lockfile`
- `bun run security:audit`
- `bun run compile`、`bun run check`、`bun run arch:check`
- `bun run secretlint`、`bun run test`、`bun run build`
- major / high-impact update は `bun run release:check`
- browser behavior に影響する場合は E2E と手動確認

### Upstream change

- release notes、changelog、major migration guide を確認する
- deprecated / removed API、runtime、compiler、bundler option の変更を確認する
- preview package は更新目的と必要性を先に確認する

### Supply chain

- package name、scope、repository、owner、rename、replacement を確認する
- install / preinstall / postinstall script の追加・変更を確認する
- `bun.lock` の不自然な package と大量の transitive dependency 増加を確認する
- third-party Action の owner、権限、参照 SHA を確認する
- `any`、`@ts-ignore`、lint disable、test skip で CI を通さない

## Bun lifecycle scripts

`trustedDependencies` は明示 allowlist で管理する。2026-07-12 の
`bun pm untrusted` では `spawn-sync@1.0.15` の postinstall だけが blocked され、
baseline test と build に不要だったため allowlist は空にした。

追加する場合は package source、script 内容、実行理由を確認し、追加前後に
`bun install --frozen-lockfile`、`bun pm untrusted`、build、test を実行する。
`bun pm trust --all` は使用しない。

## Audit exception review (2026-08-23)

Issue #827 で期限切れだった10件を全件再評価した。すべて解消可能になったため、
`security:audit` から ignore を削除した。この2026-08-23の再評価時点では継続する
temporary exception はなく、新しい期限は不要だった。owner は dependency maintenance。
picomatch の限定受理は advisory の撤回に伴って廃止した。 [release 手順](../release.md#picomatch-の期限付き例外) を参照。

lockfile は既存 parent range の範囲内で修正版へ進めた。package owner / repository、
dependency 名、lifecycle script、`trustedDependencies` は変更せず、新しい transitive
package も追加していない。

### Resolved inventory

- [`GHSA-22p9-wv53-3rq4`](https://github.com/advisories/GHSA-22p9-wv53-3rq4)
  (`linkify-it`): `ansi-to-react` と `linkify-it` は current lockfile から既に消滅しており、
  production / tooling の dependency path はない。旧 ignore は stale だったため削除した。
- [`GHSA-3ppc-4f35-3m26`](https://github.com/advisories/GHSA-3ppc-4f35-3m26)
  (`minimatch`): `@storybook/react-vite` → docgen plugin → `glob` → `minimatch`
  と WXT → `web-ext-run` → `multimatch` → `minimatch` の build / test tooling path。
  attacker-controlled glob pattern を渡す product path はない。upstream の同一 major
  修正版 10.2.5 / 3.1.5 へ更新した。
- [`GHSA-7r86-cg39-jmmj`](https://github.com/advisories/GHSA-7r86-cg39-jmmj)
  (`minimatch`): dependency path と production 影響は上記と同じ。複数の非隣接
  `GLOBSTAR` を含む attacker-controlled pattern が必要で、TABBIN は固定した tooling
  pattern だけを使う。upstream 修正版 10.2.5 / 3.1.5 へ更新した。
- [`GHSA-23c5-xmqv-rm74`](https://github.com/advisories/GHSA-23c5-xmqv-rm74)
  (`minimatch`): dependency path と production 影響は上記と同じ。nested extglob と
  non-match input が必要で product input から到達しない。upstream 修正版
  10.2.5 / 3.1.5 へ更新した。
- [`GHSA-c2c7-rcm5-vvqj`](https://github.com/advisories/GHSA-c2c7-rcm5-vvqj)
  (`picomatch`): WXT visualizer / unimport / Vite plugin、Storybook plugin、
  React Doctor → `micromatch` の build / test tooling path。attacker-controlled extglob
  は渡さない。upstream の同一 major 修正版 2.3.2 / 4.0.4 へ更新した。
- [`GHSA-fx2h-pf6j-xcff`](https://github.com/advisories/GHSA-fx2h-pf6j-xcff)
  (Vite): WXT → `vite-node` → Vite 6 の tooling path だけが対象で、direct Vite 8
  と extension production bundle は対象外。network-exposed dev server と Windows
  path 条件を満たす設定はない。upstream 修正版 6.4.3 へ更新した。
- [`GHSA-p9ff-h696-f583`](https://github.com/advisories/GHSA-p9ff-h696-f583)
  (Vite): dependency path と production 影響は上記と同じ。unauthenticated client が
  network-exposed dev server の WebSocket へ到達する条件はない。upstream 修正版
  6.4.3 へ更新した。
- [`GHSA-mh99-v99m-4gvg`](https://github.com/advisories/GHSA-mh99-v99m-4gvg)
  (`brace-expansion`): WXT → `web-ext-run` → `multimatch` → `minimatch` 3 と、
  Storybook / ESLint 系 → `minimatch` 10 の build / test tooling path。外部入力の
  brace pattern は渡さない。後続 advisory も直す upstream 修正版 1.1.18 / 5.0.9
  へ更新した。
- [`GHSA-qwww-vcr4-c8h2`](https://github.com/advisories/GHSA-qwww-vcr4-c8h2)
  (`react-router`): `react-router-dom` から production bundle に入る唯一の runtime
  path。exploit は unstable React Server Components action API が条件だが、TABBIN は
  client-side router だけを使う。互換 pair の `react-router-dom` / `react-router`
  7.18.2 が公開済みになったため更新した。
- [`GHSA-rgw5-rvv9-x895`](https://github.com/advisories/GHSA-rgw5-rvv9-x895)
  (`brace-expansion`): dependency path と production 影響は上記 brace advisory と同じ。
  attacker-controlled expansion が必要で product path はない。bypass も解消する
  upstream 修正版 1.1.18 / 5.0.9 へ更新した。

`defu`、`lodash-es`、`postcss`、`rollup`、`shell-quote`、
`tmp` は引き続き同じ互換世代の修正版を top-level `overrides` で固定する。

### Publish audit refresh (2026-10-01)

- `fast-uri` は authority / host 正規化の advisory に対応する `3.1.8` に固定する。
  `ajv` の `^3.0.1` の範囲内で更新する。
- `undici` の一律 7 系 override は削除する。AI SDK と `cheerio` は修正版 `7.29.1`、
  `jsdom` は要求する 8 系の `8.11.2` を lockfile に解決し、それぞれの親の互換範囲を守る。
  audit ignore、runtime version、lifecycle script の許可は変更しない。

参照: [fast-uri の host 正規化修正](https://github.com/advisories/GHSA-hrr3-gc8f-f4qj)、
[undici の TLS 検証修正](https://github.com/advisories/GHSA-w293-vg96-wgc3)。

## Vulnerability response

### node-forge の緊急更新（2026-12-29）

1.4.3 で監査を停止した [GHSA-9qhm-wq3j-j774](https://github.com/advisories/GHSA-9qhm-wq3j-j774)
と [GHSA-q5xr-2c22-5qfr](https://github.com/advisories/GHSA-q5xr-2c22-5qfr)
を解消し、[後続のセキュリティ修正](https://github.com/digitalbazaar/forge/blob/v1.6.0/CHANGELOG.md)
も含む npm 公開版 1.6.0 を採用した。公開は 2026-12-29T00:21:49.292Z。
今回の初回解決のみ、一時ディレクトリの Bun 設定で node-forge を7日待機から外した。
レジストリの integrity と lock を照合し、追加の依存やインストールスクリプトがないことを確認した。
通常設定、監査の High / Critical 判定、署名検証、ライセンス検証は維持する。

### node-forge 公開版移行 (2026-11-10、Issue #1067)

`web-ext → @devicefarmer/adbkit → node-forge` は開発ツールの依存で、
production bundle には含めない。旧 Git snapshot と NULL-parameter patch は、
公開版 `1.4.3` の実 RSA probe が通ることを確認して置き換えた。
[upstream 1.4.3 の CHANGELOG](https://github.com/digitalbazaar/forge/blob/v1.4.3/CHANGELOG.md)
には 1.4.1 以降の nested DigestAlgorithm 要素数・非正規 NULL の拒否と、
1.4.3 の追加 security fix が記録されている。

直接依存と override は `1.6.0` に固定し、すべての nested / aliased lock 解決を
公開 npm artifact の integrity と照合する。`tools/security-audit-policy.json` の
schemaVersion 2 が active な公開版の source、owner、根拠、tracking Issue を記録し、
`node-forge-release-policy.ts` の固定 version / integrity と一致することを検証する。
旧 Git source、混在した解決、forge patch map の残存、hash の改変を拒否する。
旧 backport の期限だけを延長した承認は作らない。

`verify:node-forge-backport` のコマンド名は CI 互換のため維持し、公開版でも実 RSA の
正常署名・改変メッセージ・OID のみ / OID + 空 NULL の受理と、余分な要素 / 非空 NULL
の拒否を検証する。`security:audit` は policy / lock 照合 → この probe →
`run-security-audit.ts` により全依存の生 JSON 応答を High / Critical で判定する。
node-forge を対象とする監査例外は追加しない。
Forge の dual license は同梱 LICENSE に基づき BSD-3-Clause を選択する。

Bun の7日待機は通常どおり維持する。1.4.3 の npm 公開日時は
2026-11-04T01:06:47.014Z で、初回解決時だけ security update として
一時設定の `minimumReleaseAgeExcludes = ["node-forge"]` を使用した。
他依存の待機期間と repository の `bunfig.toml` は変更せず、lock 差分が Forge だけであること、
配布 integrity、probe、監査、通常設定での `bun install --frozen-lockfile` 成功を確認する。
`trustedDependencies` は空のまま、不要な lifecycle script 許可は追加しない。

旧 backport の再導入を検出する schemaVersion 1 の検証と元の承認 anchor は残す。
その source / patch bytes / lock binding、最大30日の期限、未来日・期限切れ・日付のみの
延長拒否を historical fixture で検証し、公開版 policy への移行で保護を削除しない。
patch 削除は、Git base の承認済み patch bytes と binding を検証し、head が上記公開版に
完全に移行し、旧 patch の file/map/source が残らない場合だけ許可する。
他の patch の編集・削除・未知追加は従来どおり security review で拒否する。

### 定期監査と通知

Issue #908 の `.github/workflows/security-audit.yml` は毎日 **03:23 UTC
（12:23 JST）** に default branch の現在の lockfile を監査する。`workflow_dispatch`
からも実行でき、依存・workflow・契約テストの変更 PR では同じ job を下記の PR 用の基準で検証する。
Node / Bun は repository pin、install は `--frozen-lockfile` を使い、
`security:audit` の policy 検証 → backport probe → `run-security-audit.ts` を実行する。
すべての High / Critical、policy 検証や probe の失敗、
registry / network 等による監査不能はすべて失敗とし、ログ保存のために終了コードを
握りつぶさない。setup failure も「監査未実行」として表示し、安全とは扱わない。
ブラウザ設定・権限・データモデル、既存 CI / release gate の必須性は変更しない。

失敗は `track-failure` job が **追跡 Issue 1件** に記録する（Issue #1289）。

- 対象は `develop` の定期実行と手動実行。監査の不合格、準備段階の失敗、時間切れを失敗として扱う。
- 追跡 Issue が無ければ `security` label 付きで作成し、あれば本文の最新の実行を更新する。
  `github-actions[bot]` が作成し、本文の先頭に目印のある Issue だけを対象にする。
- 失敗が続く間は本文だけを更新する。失敗から復旧したとき、再び失敗したときはコメントも残す。
- 復旧したら、コメントを残して Issue を自動で閉じる（2027-01-02 決定）。閉じた後に失敗した場合は、
  新しい Issue を作らず同じ Issue を開き直す。復旧後に人が開き直した Issue は、次の成功では閉じない。
- 権限はこの job の `issues: write` だけ。checkout や repository code の実行は行わない。
  PR（fork を含む）では job 自体を実行しないため、read-only token でも PR の結果に影響しない。
- Issue への書き込みに失敗した場合は job を失敗にし、通知漏れを隠さない。

あわせて GitHub Actions の **failed workflow run notification** も使える。
dependency maintenance 担当者は GitHub 個人設定の Notifications → Actions で
email / web 通知を有効にし、必要なら failed runs のみを選ぶ。定期実行の通知先は
workflow 作成者で、cron 変更者または無効化後の再有効化者へ変わることがある。
手動実行は実行者が通知を受け取る。リポジトリを Watch するだけで全保守担当者への
配信を保証する仕組みではないため、cron 変更・担当交代時は通知先と設定を確認する。
PR 作成だけでは schedule は有効にならず、workflow が default branch に入る必要がある。
GitHub 側で schedule が遅延・無効化されることもあるため、Actions の実行履歴で
日次 run を確認し、必要なら再有効化・手動実行する。

失敗通知から該当 run の job summary と失敗 step を開く。audit 実行後の生ログは
`security-audit-log` artifact に14日保存する。setup failure には audit artifact が
ないため setup step のログを確認する。advisory は既存の Renovate vulnerability PR /
Dependency Dashboard と照合して一つの修正へ集約し、監査障害は復旧後に再実行する。
この workflow は追跡 Issue 以外の Issue / PR を作成・変更せず、通知サービスの secret を
要求しない。例外の根拠・担当・追跡 Issue・期限は前節の
policy verifier で継続検証し、期限の自動延長や新しい ignore は行わない。

参考: [GitHub Actions の通知先と設定](https://docs.github.com/en/actions/concepts/workflows-and-actions/notifications-for-workflow-runs)、
[schedule の実行条件](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)。

### PR での扱い

PR では **その PR が新しく持ち込んだ High / Critical だけ** を止める（Issue #1289 で決定）。
CI の `Lint & Type Check` と、依存変更 PR で動く定期監査 workflow の両方が
`security:audit:pr` を使う。

- PR の test merge の第1親（base の先端）の `bun.lock` と比べ、脆弱な版が base に無ければ
  持ち込みとして失敗にする。同じパッケージの別の脆弱な版を追加した場合も止める。
- base に同じ版がある脆弱性は warning とログの `preexisting` に残し、PR は止めない。
  定期監査の追跡 Issue で対応する。
- 監査サービスの障害、base の lockfile を読めない場合、policy / probe の失敗は従来どおり失敗にする。
- `develop` / `main` への push、手動実行、定期監査、`release:check` は `security:audit` を使い、
  既存分も含めてすべての High / Critical を止める。

### Release audit と Renovate の役割

`release:check` / `release:zip` は直前に同じ `security:audit` を実行する。
監査不能（registry / network / authentication / lockfile / process failure）も
非ゼロ終了として配布を止め、障害復旧後に gate 全体を再実行する。
通常 CI と Issue #908 の定期監査は早期検知、release gate は配布時点の合否を担う。
完了済みの Issue #924 はこの release gate、Issue #940 は PR の依存差分 review、
Issue #935 は CodeQL のソース解析を担当する。定期監査はコード変更がない日にも
現在の全 lockfile と backport の期限を調べるため、それぞれの gate を維持する。

監査が advisory を報告したら、依存経路と production / tooling への影響を確認し、
Renovate の vulnerability PR / Dependency Dashboard の OSV 情報と突き合わせる。
既存の security label、最低修正版への更新方針、automerge 無効を維持し、更新または
検証済み override をレビューして frozen install・監査・品質 gate を再実行する。
Renovate が更新できない Git snapshot とローカル patch は担当者が手動再評価する。
期限更新には新しい追跡 Issue、影響評価、upstream status、根拠、owner、新期限を
個別 PR に記録する。同じ PR で承認履歴の末尾に新しい Issue のレコードを追加し、
policy をその最新レコードに合わせる。履歴は追記のみとし、以前の記録は書き換えない。
同じ Issue の再利用、日付の巻き戻し、未承認の期限、policy の日付だけの延長を
verifier が拒否する。監査障害を理由とする例外化は行わない。

## Initial rollout

最初の Renovate dependency PR は exact-version pin migration 専用として扱い、通常 update
と混在させない。`package.json` と `bun.lock` の差分、CI、PR 本文の security checklist、
high-impact package の grouping、Dashboard approval を確認してから手動 merge する。
定期的な lockfile maintenance は初期運用では有効化しない。

## Runtime toolchain updates

Node / Bun runtime version は `.node-version` / `.bun-version` を canonical source とする。

- `.node-version` は Renovate の `nodenv` manager で検知する
- `.bun-version` は Renovate の `bun-version` manager で検知する
- `enabledManagers` に `custom.regex` を含め、`package.json` 内の runtime version source を
  同一 dependency identity として検知する
- Node runtime の package.json sync 対象: `engines.node`
- Bun runtime の package.json sync 対象: `engines.bun` と `packageManager`
- Node runtime と Bun runtime は別々の `groupName` でグルーピングする
  - Node group: `nodenv` + `custom.regex` (`node-version` datasource) `minimumGroupSize: 2`
  - Bun group: `bun-version` + `custom.regex` (`npm` datasource, packageName `bun`) `minimumGroupSize: 3`
- runtime update は Dependency Dashboard 承認後に PR を作成する
- runtime update の automerge は禁止
- `@types/node` は Node major update と無条件に自動同期せず、runtime major migration として人間が確認する
- Node major と `@types/node` major の不一致は `bun run verify:toolchain-versions` で検知する
- CI の各 job では `bun install --frozen-lockfile` の前に `bun run verify:toolchain-versions` を実行する
- `sync:toolchain-versions` は Renovate runtime PR automation の primary path ではなく、
  ローカルでの診断 / 手動補助ツールとして残している
- Bun の版を検査するツールとテストは `.bun-version` を読み、版を直接書かない
- Bun update 後は `bun install --frozen-lockfile`、`bun run security:audit`、
  `bun run quality:check`、`bun run build`、`bun run build:firefox` を review 時に確認する
- runtime update は human manual merge とする
