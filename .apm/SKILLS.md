# TABBIN のスキル

[実装指示書](skills/tabbin-task/SKILL.md) と [OpenCode の使い方](../docs/maintenance/opencode.md) を参照。
通常の実装は DeepSeek が PR 本文も作成し、作業ブランチの通常 push と develop 向け PR 作成まで追加承認なしで進める。
必要な手順だけを読み、生成先の変更は `.apm` から同期する。

## skill 一覧

| skill | 使う場面 | 使わない場面 |
| --- | --- | --- |
| [`tabbin-task`](skills/tabbin-task/SKILL.md) | 指示書の作成・受け取り・レビュー、専用 worktree、通常の実装から PR まで。 | 調査や質問だけ。 |
| [`commit-push-pr`](skills/commit-push-pr/SKILL.md) | 設計担当が Issue から PR まで進める、検証済みの変更を公開する、PR を分ける。 | 既存 PR のレビュー対応。 |
| [`github-pr-review`](skills/github-pr-review/SKILL.md) | Open PR に付いた指摘の検証、採否、修正、push。 | CI 失敗や競合だけの解消。 |
| [`check`](skills/check/SKILL.md) | format / lint / type / test をまとめて実行し、失敗を直す。 | 個別のテスト選択、原因不明の不具合。 |
| [`test-selection`](skills/test-selection/SKILL.md) | Vitest のテストを選ぶ、先に書く、coverage を確かめる。 | Playwright、全体の自動修正。 |
| [`e2e-testing`](skills/e2e-testing/SKILL.md) | 実ブラウザの Playwright E2E、Academy の撮影。 | ロジックや部品だけの確認。 |
| [`systematic-debugging`](skills/systematic-debugging/SKILL.md) | 原因が分からない不具合や、作業の失敗の反復を切り分ける。 | 原因が明らかな修正。 |
| [`react-doctor`](skills/react-doctor/SKILL.md) | React の変更後と commit / PR 前の診断。 | 見た目や使い勝手の見直し。 |
| [`tabbin-unslop`](skills/tabbin-unslop/SKILL.md) | 画面の情報の優先順位、余白、配色、文言、動きを見直す。 | 機能や速度だけの調査。 |
| [`security-review`](skills/security-review/SKILL.md) | 権限、storage、入力、AI、依存に触れる差分を安全面から見る。 | 一般のコードレビュー。 |
| [`harness-orchestrate`](skills/harness-orchestrate/SKILL.md) | 本人が明示した旧ハーネスでの監査だけ。 | 通常の作業すべて。 |

長いログの圧縮（RTK）と大量集計・履歴の復旧（context-mode）は skill ではなく
[コンテキスト最適化](../docs/maintenance/codex-context-optimization.md) に置く。
52 個から減らした理由と、消した skill の行き先は
[スキル最小化の記録](../docs/maintenance/skill-minimization.md) を参照。

## 旧ハーネスの監査

本人が明示したときだけ `$harness-orchestrate` を使う。初期化、分担、検証は
[監査手順](prompts/harness-orchestrate.prompt.md) を参照。
通常のタスクで run や自己改善ログは不要。
設定保護・初回編集・品質・公開のガードは維持する。PreCompact は ACTIVE がある場合だけ。
状態 JSON は `.agents/harness/` に置き、更新後は `bun run harness:validate` で確認する。

| command | 用途 |
| --- | --- |
| `bun run harness:start` | ACTIVE run、`task.md`、初期状態ファイルを作る。 |
| `bun run harness:plan` | `planner.json` と `orchestrator.json` に作業分解を記録する。 |
| `bun run harness:checkpoint` | `generator.json` に検証の記録を追記する。 |
| `bun run harness:evaluate` | Evaluator を始める前の `evaluator.json` を準備する。 |
| `bun run harness:status` | ACTIVE run の引き継ぎを表示する。 |
| `bun run harness:validate` | ACTIVE run の JSON を検証する。 |
| `bun run harness:audit` | 変更ファイル、証跡、残る課題の候補を確認する。 |
| `bun run harness:surface-audit` | skill、hook、品質ゲート、APM 同期の採点を表示する。通常の設定保守でも使う。 |
| `bun run harness:security-audit` | hook / prompt / skill の危険な記述を探す。通常の設定保守でも使う。 |
| `bun run harness:worktree` | [並列 worktree](../docs/maintenance/codex-parallel-worktrees.md) を管理する。 |
