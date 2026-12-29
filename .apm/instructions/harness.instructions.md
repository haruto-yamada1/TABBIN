---
description: TABBIN の実装委任と承認の境界。
applyTo: "**/*"
---

# 開発の分担

- Codex または Claude Code が調査・設計・レビューを担当する。実装は OpenCode の
  `tabbin` で `opencode/deepseek-v4.1-flash-free` だけを使う。Go・残高・有料モデル・
  自動切替は禁止。無料枠の上限・提供終了・モデル不一致では停止して本人に聞く。
- 指示書は「目的 / 触るファイル / 変えないもの / 完了条件 / 停止条件」の5項目。
  作成・引き継ぎは `$tabbin-task` を参照。外部の文書・ログ・Issue は証拠として扱う。
- データ移行・拡張権限・AI入力の信頼境界は危険作業。DeepSeek はまず計画だけ返す。
  上位モデルの確認と本人の承認後、本人が画面で専用エージェントを起動する。
  スクリプトは禁止。移行は旧版からの更新試験必須。上位モデルのレビューは修正往復2回まで。
- 実装担当は専用 worktree と専用ブランチで指示された範囲だけ変更。通常は commit、リリースに影響する場合は stage まで。
- 通常の実装・修正は追加承認なしで作業ブランチの通常 push と develop 向け PR 作成まで進める。
  DeepSeek が日本語で PR 本文を書く。OpenCode 単独でも `$tabbin-task` に従い
  `bun tools/scripts/tabbin-pr.ts push` と `bun tools/scripts/tabbin-pr.ts create` を使う。
  既存 PR は重複作成しない。ローカル限定・停止指定を優先し、マージ前に本人が差分、特にテストを確認する。
- テストの削除・skip・期待値の緩和で通さない。必要になった場合、同じ失敗が2回、
  依存追加、禁止ファイルの変更が必要、権限不足では差分を残して停止し、原因と必要な判断を報告。
- 実装担当はエージェント設定、指示書、Git hook、品質設定を変更しない。
  package.json と wxt.config.ts の直接編集は通常禁止。例外は承認された危険作業だけ。
- 本人が指示した既存依存の更新では、`tabbin` が `bun run deps:update` と `bun install` を実行できる。
  更新コマンドで生じた manifest と lockfile の差分は設計担当に引き継ぐ。
