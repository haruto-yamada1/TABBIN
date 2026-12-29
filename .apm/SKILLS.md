# TABBIN のスキル

[実装指示書](skills/tabbin-task/SKILL.md) と [OpenCode の使い方](../docs/maintenance/opencode.md) を参照。
通常の実装は DeepSeek が PR 本文も作成し、作業ブランチの通常 push と develop 向け PR 作成まで追加承認なしで進める。
必要な手順だけを読み、生成先の変更は `.apm` から同期する。

## 旧ハーネスの監査

本人が明示したときだけ `$harness-orchestrate` を使う。初期化、分担、検証は
[監査手順](prompts/harness-orchestrate.prompt.md) を参照。
通常のタスクで run・自己改善ログ・自動イベント記録は不要。
設定保護・初回編集・品質・公開のガードは維持する。PreCompact は ACTIVE がある場合だけ。
状態 JSON は `.agents/harness/` に置き、更新後は `bun run harness:validate` で確認する。

## ハーネス関連 command

| command | 用途 |
| --- | --- |
| `bun run harness:start` | ACTIVE run、`task.md`、初期状態ファイルを作成します。 |
| `bun run harness:plan` | `planner.json` と `orchestrator.json` に作業分解を記録します。 |
| `bun run harness:checkpoint` | `generator.json` に実装・検証 checkpoint を追記します。 |
| `bun run harness:evaluate` | Evaluator 起動前の `evaluator.json` を準備します。 |
| `bun run harness:status` | ACTIVE run の handoff を表示します。 |
| `bun run harness:audit` | schema、変更ファイル、証跡、follow-up 候補を確認します。 |
| `bun run harness:surface-audit` | skill、hook、品質ゲート、APM 同期の deterministic scorecard を確認します。 |
| `bun run harness:learn` | Evaluator 指摘や governance event から `learning.json` を作ります。 |
| `bun run harness:profile` | Planner / Generator / Evaluator / Optimizer の運用面を確認します。 |
| `bun run harness:validate` | ACTIVE run の JSON 状態を schema 検証します。 |
| `bun run harness:schemas` | `.apm/harness/schemas/` を再生成します。 |
| `bun run harness:governance -- --kind <kind> --severity <level> --message <text>` | 判断、警告、再発防止候補を `governance.jsonl` に記録します。 |

## skill 一覧

`tabbin-task` が指示書の作成・レビュー・引き継ぎの入口です。

### ハーネス / エージェント運用

| skill | 使う場面 |
| --- | --- |
| `harness-orchestrate` | 明示された監査でのみ、Planner / Generator / Evaluator / Optimizer の流れを管理します。 |
| `harness-planner` | ハーネス run の要件、制約、検証方針を分解し、`planner.json` と `orchestrator.json` を更新します。 |
| `harness-generator` | Planner の plan に沿って実装し、checkpoint と検証証跡を `generator.json` に残します。 |
| `harness-evaluator` | fresh-context で成果物、証跡、source-of-truth を評価し、`evaluator.json` に判断を書きます。 |
| `harness-optimizer` | 作業中のつまずきから、許可範囲内の再発防止の実装・検証と `learning.json` の記録まで進めます。 |
| `agent-automation-recommender` | Codex、Cursor、Claude などの automation 改善候補を repo 固有に監査します。 |
| `agent-introspection-debugging` | エージェントがループ、矛盾、source-of-truth 逸脱、tool/context 起因の失敗を起こすときに使います。 |
| `dispatching-parallel-agents` | 共有状態に依存しない 2 つ以上の独立タスクを並列 agent に分担します。 |
| `subagent-driven-development` | 実装計画を複数サブエージェントで進めるときに使います。 |
| `babysit` | PR を merge-ready に保つため、コメント、競合、CI を継続的に処理します。 |

### 計画 / 実装プロセス

| skill | 使う場面 |
| --- | --- |
| `brainstorming` | 設計が未確定の小〜中規模の新機能・挙動変更で、実装前に目的と設計を固めます。明示的な旧ハーネス監査では `harness-orchestrate` / `harness-planner` を優先します。 |
| `writing-plans` | 仕様や要件から、実装可能な手順書を作るときに使います。 |
| `grill-with-docs` | 計画を TABBIN のドメインモデルと照合し、用語を磨き、決定が固まったら CONTEXT.md / ADR を更新するグリリングセッションです。 |
| `executing-plans` | 既存の実装計画を、検証 checkpoint 付きで実行します。 |
| `test-driven-development` | 機能追加、bugfix、refactor の前に failing test を作り、red-green で進めます。 |
| `systematic-debugging` | test failure、bug、予期しない挙動の root cause を調べるときに使います。 |
| `verification-before-completion` | 完了報告、PR、commit 前に fresh verification を必ず確認します。 |
| `using-git-worktrees` | 大きな feature work や計画実行を、隔離 worktree で始めるときに使います。 |
| `finishing-a-development-branch` | 実装完了後、merge、PR、保持、破棄の選択肢を整理します。 |

### 品質チェック / レビュー

| skill | 使う場面 |
| --- | --- |
| `check` | `$check` 相当。`bun run quality:check` を実行し、失敗を修正して再実行します。 |
| `react-doctor` | React 変更後、早い段階で問題を検出します。 |
| `requesting-code-review` | 実装完了後や merge 前にレビューを依頼するときに使います。 |
| `receiving-code-review` | review feedback を受け取り、妥当性を確認して対応します。 |
| `github-pr-review` | Open GitHub PR の review feedback を投稿者に依存せず検証し、修正、push、thread reply、resolve、学びの昇格まで行います。 |
| `security-review` | Browser extension の権限、storage、user content、依存関係、release-sensitive code を確認します。 |
| `web-design-guidelines` | UI、UX、accessibility、visual quality をレビューします。 |
| `e2e-testing` | TABBIN の WXT browser extension flow に Playwright E2E を追加・修正・調査します。 |

### プロジェクト管理 / Git / PR

| skill | 使う場面 |
| --- | --- |
| `github-issue-implementation` | GitHub Issue を live contract として確認し、隔離 worktree で根本原因の修正と検証を行う implementation phase です。 |
| `split-to-prs` | 現在の変更や大きな作業を、小さく review しやすい PR に分割します。 |
| `commit-push-pr` | Issue URL だけで調査・実装・検証から `develop` 向け Open PR まで進める入口です。実装済み変更の publish-only、および staged changes から新規 branch を切って commit → push する staged-only モード（旧 `git-staged-branch-commit-push` を統合）にも使います。 |

### APM / 設定作成

| skill | 使う場面 |
| --- | --- |
| `create-hook` | Codex / Claude Code / Cursor 各クライアントの hook 仕様に合わせて hook file と設定を作成・更新します。 |
| `create-rule` | Codex (`AGENTS.md` / `.apm/instructions/`)、Claude Code (`CLAUDE.md` / `.claude/rules/`)、Cursor (`.cursor/rules/*.mdc`) など各クライアントの永続 AI guidance を作ります。 |
| `create-skill` | AI エージェント向け skill を作成・編集・検証します。旧 `writing-skills` の TDD 執筆手法（RED-GREEN-REFACTOR）と参照資料を統合済み。Codex / Claude Code / Cursor 共通で使えます。 |
| `create-subagent` | Codex / Claude Code / Cursor 各クライアントの agent 定義（system prompt と設定）を作ります。 |
| `migrate-to-skills` | Cursor rule や slash command を Agent Skill へ移行します。 |
| `find-skills` | 目的に合う既存 skill や install 可能な skill を探します。 |
| `statusline` | Claude Code / Cursor CLI 専用。CLI status line / prompt footer をカスタマイズします。Codex / Gemini では該当機能がありません。 |
| `shell` | `/shell` と明示された literal shell command を実行します。 |

### UI / React / Frontend

| skill | 使う場面 |
| --- | --- |
| [`tabbin-unslop`](skills/tabbin-unslop/SKILL.md) | 「AI っぽさをなくしたい」「一覧がごちゃつく」など、TABBIN の画面を見直し、操作を保ったまま情報の優先順位や見た目を整えるときに使います。 |
| `animation-best-practices` | hover、tooltip、button feedback、transition、flicker 対策など CSS animation を扱います。 |
| `vercel-composition-patterns` | React component composition、compound components、boolean props 解消、API 設計を扱います。 |
| `vercel-react-best-practices` | React の performance、rendering、data fetching、bundle 最適化を扱います（Next.js / RSC / SSR 固有ルールは除外済み、WXT 向け React 共通部分のみ）。 |

### トークン圧縮 / Caveman

caveman 系 skill は出力・入力 token を圧縮しつつ技術的正確さを保つためのものです。
`JuliusBrussee/caveman` 由来で `.apm/skills/` から APM 配布しています。

Codex の通常経路は採用確認済み端末の Headroom proxy と透過 cache です。tool 選択は
native tools を使い、未導入端末でもそのまま続けます。詳細は
[Codex context optimization runbook](../docs/maintenance/codex-context-optimization.md)
を参照してください。他 client は各環境の routing と既存 hook に従います。

| Skill | 選ぶ場面 |
| --- | --- |
| [`rtk`](skills/rtk/SKILL.md) | 長い test / lint / build ログの圧縮。短い観測・厳密な diff・少量 JSON は native tools または `rtk proxy`。 |
| [`context-mode`](skills/context-mode/SKILL.md) | 大量集計・横断検索・長い履歴の復旧を明示的に行うとき。未配備なら対象を絞った native tools。 |

全 shell への RTK 付与や context-mode 転送は要求しません。caveman 系は明示的に
`/caveman-*` や caveman mode を指定したときのみ使い、memory file やコメント形式の
圧縮を補います。

| skill | 使う場面 |
| --- | --- |
| `caveman` | caveman mode で出力 token を圧縮します。`/caveman`、caveman mode、token 効率化の依頼で使います。lite / full / ultra / wenyan-* の強度があります。 |
| `cavecrew` | caveman 圧縮された subagent へ作業を委譲する判断軸です。investigator / builder / reviewer の使い分けと tool-result 圧縮を扱います。 |
| `caveman-commit` | commit message を conventional commits で圧縮生成します。`/caveman-commit`、staging 時に自動起動します。 |
| `caveman-compress` | `CLAUDE.md` など memory file を caveman 形式へ圧縮します。`/caveman-compress FILEPATH` で実行し、backup を `.original.md` に残します。shell 出力や通常の Codex tool 呼び出しは変更しません。 |
| `caveman-review` | PR / diff review comment を 1 行圧縮で出します。`/caveman-review`、PR review 時に使います。 |
| `caveman-stats` | Claude Code 専用。session log から実 token 使用量と推定削減効果を出します。`/caveman-stats` で起動します。他クライアントでは動作しません。 |
