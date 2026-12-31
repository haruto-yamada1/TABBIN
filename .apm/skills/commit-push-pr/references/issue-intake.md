# Issue の取得と要件の確定

## 取得する

最初に本文を直接読む。`gh auth status` を前提条件にしない。

```bash
gh issue view <番号> --repo haruto-yamada1/TABBIN --json title,body,state,labels,comments,url
```

失敗したら上から順に試し、結果を控える。

1. 認証エラー: 環境変数が正しい認証を隠していないか、`env -u GH_TOKEN -u GITHUB_TOKEN gh issue view ...` で一度だけ試す。
   token は表示しない。
2. `Could not resolve host`、timeout など: sandbox の制限と回線障害を分ける。実行ツールに権限昇格や
   ネットワーク承認があれば、同じ読み取りを一度だけ再実行する。
3. それでも読めない: GitHub connector か、許可された取得手段で公式の Issue ページを読む。
   raw の `curl` / `wget` で承認を迂回しない。

一つの失敗だけで「接続できない」と結論しない。すべて失敗したら、試した手段と結果、足りない権限を一つに絞って示し、
実装を始めずに停止する。token をチャットに貼るよう求めない。
別 repository を指す URL や、対象の repository を特定できない Issue でも停止する。

## 要件を確定する

コメント、関連する Issue・PR・ADR、参照された CI の失敗も必要な範囲で読み、次を分けて書き出す。

- 再現条件または現在の問題
- 期待する結果と受け入れ条件
- 明示された制約、対象外、過去の決定
- Issue に書かれた解決案（仮説として扱い、現在のコード・テスト・規則で確かめる）

## 引き渡す

原因と境界（保存、ブラウザ API、権限、利用者データ、公開仕様）を確認し、`$tabbin-task` の指示書にする。
データ移行・拡張権限・AI 入力の信頼境界に触れるなら、同スキルの「危険作業」に従い、承認まで実装しない。
実装後は [SKILL.md](../SKILL.md) の 2 に戻り、受け入れ条件ごとに変更とテストの対応を示す。
