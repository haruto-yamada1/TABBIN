# 専用 worktree の手順

## 場所と再利用

- 本人が場所や既存 checkout を指定したらそれに従う。指定がなければ `.worktrees/<名前>` に作る。
  リポジトリ内に置く場合は先に `git check-ignore -q .worktrees` で除外を確かめる。
- OpenCode に渡す checkout は、親階層に別の AGENTS.md がない場所を選び、二重読込を避ける。
- `git worktree list` とブランチ一覧で同じ Issue の作業場所を探す。再利用するのは、候補が一つだけで、
  未保存の差分がないか、すべてその Issue の作業だと説明できる場合に限る。候補を絞れなければ確認する。

## 作成

```bash
git fetch origin develop
git worktree add --no-track .worktrees/<名前> -b <種別>/<要約> origin/develop
cd .worktrees/<名前>
bun install --frozen-lockfile
bun run apm:sync
git status --short --branch
```

`--no-track` は、作業ブランチの上流が develop になり push 先を誤ることを防ぐ。
作成後の調査・編集・検証はすべてこの場所で行う。

## 開始前の確認

変更に最も近いテストを実行し、開始時点の成否を控える。失敗していれば、既存不具合・環境・
今回の変更のどれかを切り分けてから進む。`node_modules` を他の checkout への symlink にしない。

## 守ること

- 他者の変更や元の checkout の差分を stash、reset、restore、commit しない。
- PR 作成後も worktree を残す。削除は本人の依頼があるときだけ、未保存差分と未公開 commit を示して行う。
- Codex で複数 Issue を並行するときの上限・port・後片付けは
  [並列 worktree 運用](../../../../docs/maintenance/codex-parallel-worktrees.md) に従う。
