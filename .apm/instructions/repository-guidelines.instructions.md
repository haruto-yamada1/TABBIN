---
description: 開発・検証と公開操作の境界。
applyTo: '**/*'
---

# リポジトリガイドライン

- 日本語で結果・理由・検証・残る問題を簡潔に報告。段階承認を守り、未確認事項は明示する。
- WXT / React / TypeScript。対象の実装、呼び出し元、既存 helper、近傍テストから確認。
  生成物は手編集しない。書式は oxfmt、lint は Oxlint。新しい依存は本人に確認する。
- Saved Tabs は `docs/architecture/ddd.md` と対象の公開契約を先に確認する。
  Academy 撮影は起動前に `$e2e-testing` の撮影手順と指定の2文書を読む。
- コード変更・commit 前は `bun run quality:check`、自明でない変更では
  `bun run test:coverage` も実行。`vitest.ci.config.ts` の global / per-glob しきい値を維持する。
  リリースに影響する変更は stage 後に設計担当へ渡す。設計担当が `bun run release:check`
  を通してから同じ差分を commit する。同一差分の成功結果は再利用する。
- エージェント設定の保守は設計担当が行う。`.apm/` が原本。
  `bun run apm:sync` で生成し `bun run apm:check` で検査する。
- 調査・レビューだけの依頼では書き込まない。許可された実装は対象パスだけ stage し、
  `fix: 日本語の説明` 形式の件名で commit 後に clean を確認。他者の変更を戻さない。
  種類と版の対応は `docs/release.md` を参照。PR の題名も同じ形式にする。
  base ブランチへの直接 push、force push、リリース公開は禁止。
  Issue 作成・返信・close・approve・マージは個別の明示依頼が必要。
- 通常作業は指示書で進める。旧ハーネスの run は明示された監査時だけ使用する。
