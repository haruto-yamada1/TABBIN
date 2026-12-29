# TABBIN の開発資料

## プロジェクト構成とモジュール整理

このリポジトリは WXT ベースのブラウザ拡張機能（TABBIN）です。アプリ本体は `src/` 配下に集約されています。主要なエントリポイントは `src/entrypoints/`（`background.ts`、`options/`、`saved-tabs/`、`changelog/`）にあります。Saved Tabs の業務ロジックと画面は `src/contexts/saved-tabs/` 配下にあります。`src/features/` には Options などの既存 UI、翻訳、ナビゲーションが残っています。再利用可能な UI と共通 React コンポーネントは `src/components/` と `src/components/ui/` にあります。横断的なロジックは `src/lib/`（background helper、storage、browser wrapper）にあり、共通型は `src/types/`、定数は `src/constants/`、ユーティリティは `src/utils/` にあります。

テストは多くの場合 `*.test.ts` / `*.test.tsx` として対象コードの近くに置かれます。E2E テストは `e2e/`（`*.spec.ts`）にあります。Storybook の story と Storybook 用の補助 assets は `src/` 配下に置きます。ローカル検査や保守用スクリプトは `tools/scripts/` にあります。`.output/`、`coverage/`、`playwright-report/`、`test-results/` などの生成出力ディレクトリは手動編集しないでください。

### DDD 移行先（`src/contexts/*`）

`src/features/` 配下のドメイン機能を、段階的に `src/contexts/<context>/` の DDD レイヤ構成へ移行します（全体方針は Issue #454、最初の一手は Issue #455）。WXT の `src/entrypoints/` は維持し、UI からの依存方向は次のとおりです。

```
entrypoints → app/composition → contexts/*/presentation
                                  → contexts/*/application
                                  → contexts/*/domain
```

`infrastructure` は `domain/repositories` と `application/ports` の interface を実装します。対象 Context の公開面は `src/contexts/<context>/public-api.ts` です。別 Context の repository や adapter を直接生成せず、`src/app/composition/` で接続します。

Saved Tabs の変更前には `docs/architecture/ddd.md` と `src/contexts/saved-tabs/` の呼び出し元、公開契約、実装、関連テストを確認してください。画面は `presentation/`、業務操作は `application/`、ブラウザと永続化は `infrastructure/` が担当します。関連する Context の移行状態は、対象ブランチの実装と `docs/architecture/onion-integration-check.md` の測定 SHA を照合して判断してください。

## ビルド、テスト、開発コマンド

- `bun install`: 依存関係をインストールします（CI / local の Node / Bun runtime version は `.node-version` / `.bun-version` を参照してください）。
- `bun run dev` / `bun run dev:firefox`: Chrome / Firefox 向けに WXT dev mode を起動します。
- `bun run build` / `bun run build:firefox`: 本番用の拡張機能をビルドします。
- `bun run zip` / `bun run zip:firefox`: 拡張機能の zip 成果物を作成します。
- `bun run compile`: TypeScript の型チェックを実行します（`tsgo --noEmit`）。
- `bun run test` / `bun run test:coverage`: Vitest テストを実行します（coverage は任意）。
- `bun run e2e`: Playwright のブラウザテストを実行します。
- `bun run quality:check`: format、lint、test、Knip、重複チェックを実行します。

テスト実行コマンドの使い分け（`test:node` / `test:dom` / `test:changed` / `test:related` / `test:coverage`）の詳細は `02-vitest-local-development` を参照してください。本ファイルではビルド・開発・品質ゲートの主要コマンドだけ列挙し、テスト実行コマンドの使い分けはそちらへ委ねます。

## コーディングスタイルと命名規則

TypeScript + React を ES modules で使います。format は oxfmt（`.oxfmtrc.json`）、lint は Oxlint（`.oxlintrc.json`）で強制されます。2 スペースインデント、80 文字幅、シングルクォート、セミコロンなしです。import 整理は oxfmt の `sortImports` に任せてください。

React コンポーネントは `PascalCase.tsx`（例: `ImportExportSettings.tsx`）、ユーティリティや定数は `camelCase.ts`（例: `autoDeleteOptions.ts`）を使います。現実的な範囲で、テストは検証対象のコードの近くに置いてください。

実装前に既存の helper、型、wrapper、コンポーネント、テスト fixture を探してください。探索には `rg` と Serena の symbol search を優先し、既存の source of truth を確認してから新しい抽象を追加します。KISS / DRY / YAGNI は守りますが、TABBIN 固有の WXT、APM、完了ゲートの規則を汎用ルールで置き換えないでください。
