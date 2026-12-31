---
name: react-doctor
description: 固定版の React Doctor で React コードの安全・性能・正しさを診断して直す。コンポーネントや hook の変更後と、commit / PR 前に使う。format / lint / test の一括実行は check、見た目の見直しは tabbin-unslop。
---

# React Doctor

`bun install --frozen-lockfile` 後に、プロジェクト用のコマンドで実行する。

```bash
# 開発中: 既存の追跡ファイルの差分
bun run doctor . --verbose --scope changed --no-score

# commit / PR 前: 新規ファイルを含む全体
bun run doctor . --scope full --blocking error --no-score --json --json-compact
```

error を先に直し、再実行する。`--scope changed` は未追跡の新規ファイルを拾わないため、
commit / PR 前は `--scope full` でも確かめる。

## 通信

- `--no-score` が止めるのは score API、共有 URL、クラッシュ報告だけ。
- `--scope full` は、直接依存（devDependencies を含む）の名前とバージョンを Socket.dev へ問い合わせる。
  送信が許可されていない場合やオフラインでは、両方のコマンドに `--no-supply-chain` を付ける。
- `--no-supply-chain` を付けた場合や問い合わせに失敗した場合は、供給網の診断を省いた結果として報告する。
  診断 0 件を全診断の完了や 100 点とは書かない。点数は CI の結果で確認する。

## 守ること

- `npx` / `bunx` の `@latest` や CLI の直接実行で、版と LICENSE の検証を迂回しない。
- 検証が承認期限切れや LICENSE の変更で拒否したら、無効化せず原文と用途を確かめる。
- 用途は TABBIN のコード品質検査だけ。本体・ソース・出力を、モデル、prompt、スキル、エージェントの学習、
  比較評価、改善用データ、benchmark に使わない。その用途は別途の許諾が必要で、プロジェクト内の承認では許可されない。
- CI の 100 点の検査と既存の安全検査を、部分的な診断で置き換えない。
