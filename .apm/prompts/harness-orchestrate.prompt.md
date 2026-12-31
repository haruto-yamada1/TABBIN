---
description: Orchestrator がハーネス run を開始し、計画、サブエージェント分担、検証、Evaluator 起動まで管理する。
---

# ハーネス Orchestrator

本人が既存ハーネスでの監査を明示したときだけ、この手順を使います。
通常の実装は `$tabbin-task` に従い、run を作成しません。
通常の push・PR 作成は `$tabbin-task` の境界を守ります。有料モデルの自動起動は禁止です。

## 初期化

1. 既存の `.agents/harness/ACTIVE` を確認してください。
2. 新規 run が必要なら、次を実行してください。

```bash
bun run harness:start -- --task "<ユーザー依頼の要約>"
```

明示的な run id が必要な場合だけ、次の形を使います。

```bash
bun tools/scripts/harness.ts start --run <run-id> --task "<ユーザー依頼の要約>"
```

3. `bun run harness:status` で状態を確認してください。
4. `.agents/harness/runs/<run-id>/orchestrator.json` に計画と割り当てを追記してください。

## Orchestrator の責務

- 依頼を deliverable、制約、検証、リスクへ分解する。
- Planner として、実装順、ファイル候補、テスト戦略、rollback 条件を決める。
- Worker / Explorer / Evaluator の役割を決める。
- サブエージェントを使う場合は、担当ファイル、責任範囲、禁止事項を明確にする。
- 複数 Worker を使う場合は、write set が衝突しないように分ける。
- 進捗と判断を `orchestrator.json` に残す。
- 実装をメインセッションまたは Worker の成果物として統合する。
- 作業中と完了前につまずきを点検し、再発し得るものは証拠と改善案を最終報告に候補として示す。
  監査の範囲に含まれない規則や設定は変更しない。
- 最後に `bun run harness:audit` と `bun run harness:validate` を確認する。

## サブエージェント方針

- すぐ次の一手が結果に依存する blocking task はメインセッションで行う。
- 並列化できる調査、限定された実装、fresh-context review はサブエージェントに渡す。
- Worker には「他のエージェントも同じ codebase にいる。既存変更や他者変更を戻さない」と明記する。
- Evaluator は最後に fresh-context で起動し、`.apm/prompts/harness-evaluator.prompt.md` を使わせる。

## 状態ファイル

`orchestrator.json` は次の形で保ってください。

```json
{
  "status": "running",
  "summary": "短い orchestration サマリー。",
  "plan": [
    {
      "id": "task-1",
      "title": "実装単位。",
      "owner": "main-session または worker 名。",
      "files": ["src/example.ts"],
      "status": "pending"
    }
  ],
  "agents": [
    {
      "name": "worker-name",
      "role": "worker",
      "responsibility": "担当範囲。",
      "status": "pending"
    }
  ],
  "verification": [
    {
      "command": "bun run test -- path/to/test.ts",
      "status": "passed",
      "notes": "確認内容。"
    }
  ],
  "next_action": "次に行うこと。",
  "updated_at": "2026-05-20T00:00:00Z"
}
```

## 完了条件

- `orchestrator.json` の plan が完了または明示的に延期されている。
- `generator.json` に実装と検証証跡がある。
- 作業中の手順・tooling の問題を点検し、該当時は改善候補または未解決理由を報告に含めている。
- 必要な場合は `evaluator.json` が `approved` になっている。
- `bun run harness:validate` が通っている。
- `bun run harness:audit` で未解決の blocker がない。
- コード変更では、リポジトリの完了ゲートを実行している。

## 出力

ユーザーには、run id、現在の計画、起動したサブエージェント、次アクション、
検証結果だけを簡潔に報告してください。長い計画や状態 JSON は必要な場合だけ
ファイルに書き、インラインにしないでください。
