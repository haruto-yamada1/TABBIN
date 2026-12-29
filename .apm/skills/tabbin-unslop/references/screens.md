# 画面別の確認先

パスはリポジトリ直下から。通常の画面は `src/features/navigation/app/AppRouter.tsx` でルートをたどる。

## 保存タブ

`src/contexts/saved-tabs/presentation/` が表示を担う。`src/entrypoints/saved-tabs/main.tsx` は旧 URL の転送用。
ドメインモードの `components/SortableUrlItem.tsx` とカスタムモードの `components/ProjectUrlItem.tsx` は行の構造が異なる。

- 見出しのドメイン名が数文字しか残らないときは `components/SortableDomainCard.tsx` で操作の並びを、
  `components/domain-card/DomainCardTitle.tsx` で名前と件数の幅を調べる。装飾を抑えても何の件数かは判別できるようにする。
- 長いタイトルで右端が欠けるなら、どちらのモードか、通常時と選択時のどちらかを切り分ける。
  タイトルから親へ幅をたどり、操作の予約幅とフォーカス枠の切れを調べる。既に省略処理があれば重ねて追加しない。
- 似た名前のページを複数並べ、所属・お気に入り・選択が読み取れるかを見る。ドラッグとキーボードの並び替え、開く操作、削除確認、元に戻す経路を維持する。
  カスタムプロジェクトから外す場合と保存 URL 自体を消す場合の違いは `docs/adr/0001-saved-tabs-deletion-confirmation-policy.md` を参照する。

## 設定とインポート

`src/features/options/` の対象セクションを同じ階層の設定と比べる。項目名・現在値・変更結果の説明をひとまとまりにし、
カードを減らしてもラベルと入力欄の対応を保つ。`ImportFileDialog.tsx` では置換範囲、警告、確定と中止の区別を保ち、ダイアログを閉じた後のフォーカスも確認する。

## 一括保存プレビュー

`src/entrypoints/capture-preview/capturePreviewDialog.tsx` の件数を `src/lib/background/capture-preview.ts` と照合する。
たとえば、同じ大きさの数値カードで合計を誤読しそうなら、保存対象と除外を並べ、閉鎖予定を保存対象の内数として添える。
「保存のみ」と「保存して閉じる」の違い、除外理由、閉鎖予定がゼロの状態、実行後の結果を見分けられるかで判断する。
対象の操作は `e2e/capture-preview.extension.spec.ts` を参照する。

## AI チャット

`src/features/ai-chat/` と `src/components/ai-elements/` をたどる。本文、引用元、提案、実行確認の境界を残す。
長い URL やコードがあっても入力欄と停止ボタンを操作できるかを見る。完了済みの表示と応答中・失敗時は別々に確認する。
表示のためにモデルを呼び出したり、入力の扱いや実行権限を変えたりしない。

## 変更前後の比較

1. 同じデータ、幅、言語、テーマ、文字サイズ、操作状態で比べる。該当する条件を選び、狭幅は初期表示とウィンドウ縮小の両方を見る。
   例として、長い日本語タイトルと英語ラベルで、行の右端が重ならず、Tab で全操作に届き、フォーカス枠が欠けないことを確かめる。
2. 保存タブ・設定・インポート・AI チャットには `src/app/composition/VisualRegression.stories.tsx` の合成データがある。
   `e2e/visual/screens.visual.spec.ts` の狭幅は英語 390px、日本語は通常幅。狭幅の日本語やユーザー配色は必要に応じて別途確認する。
   `bun run test:visual` は `docs/testing/visual-regression.md` に従い、Linux の基準画像を別 OS の出力で上書きしない。
3. 操作は近傍の DOM テストと該当する拡張 E2E で確認する。強制色・拡大・キーボードは `docs/testing/a11y-regression.md` を参照する。
   `$e2e-testing` に沿って対象を `--list` で確かめる。Academy 撮影は起動前に同スキルの撮影手順と指定の 2 文書を読む。
