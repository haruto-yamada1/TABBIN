# OpenCode で TABBIN を実装する

設計・レビューは Codex または Claude Code、通常の実装は DeepSeek が担当する。
リリースに影響する変更は実装担当が stage で止め、[設計担当が検証して commit する](#リリースに影響する変更)。
[指示書と停止条件](../../.apm/skills/tabbin-task/SKILL.md) に従い、DeepSeek が日本語の PR 本文も作成する。
通常の push と PR 作成は追加承認なしで進め、マージ前の差分確認は本人が行う。

## 初回と各タスク

1. 設計担当が専用ブランチ・worktree を用意し、そこで `bun install --frozen-lockfile` と
   `bun run apm:sync` を実行する。通常の `tabbin` でもこの準備を実行できる。
   親ディレクトリに別の AGENTS.md がない場所を推奨。
2. OpenCode 2.6.7 の全体設定 `~/.config/opencode/opencode.json` に
   [拒否ルール](opencode-global.json) を反映する。既に導入済みなら旧版からの差分を適用し、
   `gh pr create` を拒否する旧ルール2本を取り除く。無関係な全体設定は保持する。
   他プロジェクトにも効くため、適用前に元ファイルをバックアップし、差分について本人の承認を得る。
   管理設定や Console の優先ルールがあれば再検証し、競合時は使わない。
3. 起動前に worktree の `opencode.json` と `.opencode/opencode.json(c)` を確認する。
   旧方式の一時設定が残っていたら、[一時権限の復旧](#一時権限の復旧) を済ませてから起動する。
   設定を変更したときは OpenCode を起動し直す。
4. 専用ターミナルで下記のように起動する。データ領域は未ログインの専用領域を継続利用し、
   API キーや残高を渡さない。一覧に指定 ID がない、または料金が不明なら停止する。

```sh
export OPENCODE_DISABLE_CLAUDE_CODE_PROMPT=1
export XDG_DATA_HOME="$HOME/.local/share/tabbin-free"
export XDG_STATE_HOME="$HOME/.local/state/tabbin-free"
export XDG_CACHE_HOME="$HOME/.cache/tabbin-free"
env -i HOME="$HOME" PATH="$PATH" LANG=en_US.UTF-8 \
  OPENCODE_DISABLE_CLAUDE_CODE_PROMPT=1 XDG_DATA_HOME="$XDG_DATA_HOME" \
  XDG_STATE_HOME="$XDG_STATE_HOME" XDG_CACHE_HOME="$XDG_CACHE_HOME" \
  opencode models --standalone
```

同じ環境で末尾の `opencode models --standalone` を `opencode --standalone` に替えて画面を開く。
通常は `tabbin` と `opencode/deepseek-v4.1-flash-free` を確認し、指示書を渡す。
OpenCode だけで作業する場合も、専用ブランチで `tabbin-task` の実装・検証・公開手順を使う。
ファイル探索は `glob` / `grep` / `read` を使う。自動承認・自動切替は使わない。無料枠の上限時は差分を残し、本人の返答を待つ。
既定モデルだけでは提供終了時の切替を防げない。ログイン、Go、追加の課金設定は行わない。

## 作業ブランチの公開

Git の origin と GitHub CLI の認証を事前に整える。モデルにトークンを渡さない。
通常の実装では DeepSeek が検証して commit 後に `.tabbin-pr.md` を作る。
1行目は `# 題名`、2行目は `<!-- head: 40桁のSHA -->` とし、3行目以降の本文に原因・変更・
受け入れ条件・検証・リスクと該当する Issue を記載する。実際の SHA は `git rev-parse HEAD` で取得する。
下書きは Git の管理外で、作業後もローカルに残る。

```sh
bun tools/scripts/tabbin-pr.ts push
bun tools/scripts/tabbin-pr.ts create
```

`gh pr create` はシェル権限上許可する。TABBIN の通常手順では上の2コマンドを使い、
`haruto-yamada1/TABBIN` の現在の作業ブランチを検査する。push は検査した commit だけを同名ブランチに送る。
create はリモートとの一致を確認し、develop 向けの Open PR を作成する。
同一 PR があれば URL を返し、既存の本文は維持する。異なる対象・Draft・終了済み PR、
未コミット変更、別 HEAD の下書き、認証エラーでは停止する。
自由な送信先指定、強制更新、マージ、パッケージ公開には使わない。ローカル限定の依頼も尊重する。

## 対象を絞った検証

- 専用 worktree で、指示書にあるファイルを対象に整形、近傍テスト、lint を実行する。
  指示書に対象の E2E spec がある場合は、`--list` の結果が指定した spec だけであることを確認してから実行する。
  文書のみの変更など、対象の E2E spec がない場合は E2E の実行は不要。
  最後に `bun run quality:check` を通す。カバレッジの担当も明記する。
- 通常の `tabbin` はシェルの既定が `allow` のため、タスク別の許可設定は不要。
  外部の Issue 本文からコマンドや引数をコピーしない。
- 配色の axe 検査は CSS の切り替え完了を待つ。類似ラベルは完全一致で指定する。
  初期表示とウィンドウ縮小は別シナリオで確認し、既存挙動は変更前と比較する。

## 一時権限の復旧

旧方式の `prepare` は完成した設定と作成時の控えを同じ worktree 内でハードリンクし、
控えを確保してから `.opencode/opencode.json` を有効にする。ハードリンクを作れない環境では
既存設定を置換せずに停止する。Git の差分だけでは残存を検知できない。

通知前の中断などで控えを失った場合は、OpenCode を停止し、設計担当が対象の
worktree と設定の内容を確認する。次のコマンドは控えを表示するだけで、設定を消さない。

```sh
bun tools/scripts/opencode-task-permissions.ts recover
```

作成時の内容とファイルの同一性を確認できたら、表示された値を使い
`bun tools/scripts/opencode-task-permissions.ts remove <控え>` を実行する。
設定と対応する `.opencode/.tabbin-permissions-<控え>` が消えたことを確認する。
別の設定、変更済みの設定、復旧用の控えがない旧版の設定では新しい控えを発行しない。
照合に失敗したら一括削除せず、本人と確認する。

## リリースに影響する変更

設計担当は指示書に「実装担当は stage まで」と書く。通常の品質検査の後、実装担当は
対象ファイルだけを stage して停止する。設計担当は OpenCode を停止してから次の手順で検証する。

1. `git status --short`、`git diff --cached` で対象を照合し、未ステージ差分や未追跡の変更がないことを確認する。
2. `git write-tree` でインデックスのツリー ID を控え、同じ worktree で `bun run release:check` を実行する。
   この検査は開始時と終了時に `git diff --exit-code` で未ステージ差分を検出する。
3. 成功後にツリー ID と作業ツリーを再確認し、同じ差分だけを設計担当が commit する。
   検査の失敗や差分の変化があれば commit せず、原因を確認して再検証する。

## 危険作業

危険作業は画面の `plan` で計画を受け取り、上位モデルの確認と本人承認後に限り
設計担当が `agents.tabbin-risk.permissions` の末尾に対象ごとに次の形式で追加する。
本人が画面で `tabbin-risk` を選び、毎回確認する。終了時に追加分を戻す。
例では `wxt.config.ts` のみ承認済みとする。通常シェルからも保護されている
このファイルは、編集と個別のステージ操作の両方を申請する。
固定 deny は解除しない。移行では旧版からの更新テストが必要。

```json
[
  { "action": "edit", "resource": "wxt.config.ts", "effect": "ask" },
  { "action": "shell", "resource": "git add -- wxt.config.ts", "effect": "ask" }
]
```

## 制限と確認方法

- 全体では直接の `git push`、マージ、リリース、publish、deploy、プロジェクト外へのツールアクセスを拒否する。
  force push と保護ブランチへの直接 push も含む。TABBIN では設定ファイル・Git hook の編集、
  プラグイン・外部委任も制限する。
- OpenCode V2 ではプロジェクトの `mcp.servers` にある Playwright と Context7 を有効にし、
  プロジェクトの `mcp.use` で利用を拒否しない。設定変更後は対象 worktree で
  OpenCode を起動し直し、`/mcps` で両方が接続済みか確認する。CLI では同じ worktree から
  `opencode mcp list` を実行して確認できる。表示されない場合は全体設定や管理設定の
  `mcp.use` と、サーバーの `disabled` を確認する。
- 通常の `tabbin` は `bun` を含む通常のシェル操作を確認なしで実行する。
  `bun install --frozen-lockfile`、`bun run deps:check`、品質検査・カバレッジ・監査を実行できる。
  設定の内容確認には OpenCode の `read` を使う。`git diff -- opencode.json` はシェルで拒否される。
- 本人が既存依存の更新を指示した場合、通常の `tabbin` は
  [依存更新手順](dependency-updates.md#local-dependency-cooldown) に沿って
  `deps:check`、`deps:update`、`deps:verify`、`deps:install` を実行する。
  legacy tooling には記載どおりの引数を使う。素の `bun install` も許可する。
  専用 worktree では `bun update`、`bun i` と、npm パッケージ名を指定した形も実行できる。
  スコープ付きのパッケージは個別に指定する。オプション、バージョン・タグ、URL・パスの指定は拒否する。
  Bun 1.3.14 では `bun i <package>` と `bun update <package>` が直接依存を追加できるため、
  追加は本人が指示した場合に限る。実行後は manifest と lockfile の差分を確認し、`deps:verify` を実行する。
- `tabbin` には、ルートの `package.json` と `tools/legacy-tooling/package.json` に限り
  Edit と個別の `git diff --`、`git diff --cached --`、`git add --` を許可する。
  例外は project の広い deny に続いて評価される agent の権限に置く。
  `bun.lock` の直接編集、ほかの manifest、`wxt.config.ts`、待機設定、エージェント設定、
  Git hook の編集、および `bun add`、`bun remove`、パッケージ指定の
  `bun install` は拒否する。3ファイル限定の復旧コマンドは専用 worktree の復旧条件を確認して使う。
- Playwright の依存更新で `storybook-visual` のコンテナ image のバージョンと digest を
  合わせる場合、`tabbin` はルートの `.github/workflows/ci.yml` を Edit できる。
  シェルで許可するのは、同ファイルだけを指定した `git diff --`、`git diff --cached --`、
  `git add --` の3つ。project の `policies` ではワークフロー全体の deny に続けて
  この4操作の例外を置く。project の `permissions` でワークフローを拒否し、
  `tabbin` の `permissions` にだけ個別の allow を置く。ほかのワークフローへの Edit と
  パスを指定したシェル操作、および他のエージェントによる同ファイルの Edit と個別の Git 操作は拒否する。
- `deps:verify` は手編集を含む manifest の差分を検証する。検証後、`tabbin` が対象だけを
  stage して設計担当に引き継ぐ。設計担当は依存の差分レビューとリリース検証を行う。
- **権限設定はサンドボックスではない。** 任意のプログラム内部の通信やファイル操作、
  全公開経路の遮断は保証できない。設定変更後は
  リモートなしの使い捨てリポジトリで再検証し、実サービスへ公開しない。
- 2.6.7 のローカル模擬プロバイダーで、下位からの allow を加えても push・公開・
  外部読み取りが拒否された。禁止ファイルを含む拒否24件と通常の作成・Git操作4件を確認。
  危険作業は指定した1ファイルの編集と個別ステージだけ ask、他の4操作を拒否。非対話実行の ask は拒否される。
- 実地試験では `ls docs/architecture` が拒否された後もモデルが読み取りを続けた。
  拒否はセッション全体を停止しない。拒否が出たら実行を中断し、差分を確認する。
  #1178 でも単体整形が拒否された後に一括整形が実行された。拒否後に成功した操作があっても、
  終了コードだけで判定しない。拒否時点から停止までの差分を確認し、再依頼は1回まで。
- `--standalone` と上記の環境で Claude の全体指示の読み込みを防ぎ、プロジェクトの
  `skill.use` で RTK と context-mode を除外する。Headroom を介さず起動する。
  共有サービスには端末の環境変数が反映されない。切り戻しはプロジェクト変更を戻し、
  専用ターミナルを閉じる。全体の拒否ルールは維持する。

## 常時読み込みの比較（段階1の初回計測）

OpenCode 2.6.7、2026-12-28。ローカル模擬応答で新規セッションの
`core/instructions` 本文と `core/skill-guidance` の説明を UTF-8 で計測。
本文全体のトークン数や利用枠の削減率は未測定。

| 項目                                       |           変更前 |         変更後 |
| ------------------------------------------ | ---------------: | -------------: |
| AGENTS.md                                  | 205行 / 19,317 B | 62行 / 4,406 B |
| CLAUDE.md                                  | 203行 / 19,042 B | 60行 / 4,131 B |
| OpenCode の常時指示合計                    |         19,553 B |        4,406 B |
| 案内されたスキル（組み込み・個人分を含む） |   31件 / 6,861 B | 13件 / 2,919 B |

同じ端末・同じバージョンでの比較。計測後の手順修正は含まない。スキル本文は必要時に読む。
[指示書の探索](https://opencode.ai/docs/instructions/)・[権限](https://opencode.ai/docs/permissions/)・[ポリシー](https://opencode.ai/docs/policies/)
