# ADR 0007　保存したタブをブラウザのサイドパネルで探す

2027-01-01 · [Issue #1019](https://github.com/haruto-yamada1/TABBIN/issues/1019)

## 判断

**本番採用は保留する。** Chrome と Firefox の専用ビルドで、閲覧中のページを閉じずに保存し、キーワードで検索してカテゴリを確認し、1 件を開けた。閲覧と検索を何度も往復する場合にタブの切り替えを減らせる。一方、初回は起動ページを開く手間があり、保存先の編集や一括操作には引き続き Saved Tabs が必要になる。広く権限を追加する前に、実際の利用者がどれだけ早く目的の URL に戻れるか、読み上げで操作できるかを確認する。

![試作パネルのカスタムモード。幅 320px の HTML 表示で合成データを検索した結果](assets/0007-side-panel.png)

## 試し方

プロジェクトルートで次を実行する。通常のビルド設定、アイコンのクリック動作、オプション画面は変えない。

```sh
./node_modules/.bin/wxt build --config wxt.sidepanel.config.ts
bun run verify:firefox-smoke-environment
./node_modules/.bin/wxt build --config wxt.sidepanel.config.ts -b firefox
```

1. 検証用の新規プロファイルを使う。Chrome は `chrome://extensions` でデベロッパーモードを有効にし、`.output/side-panel-poc/chrome-mv3` を展開済み拡張として読み込む。Firefox は `about:debugging#/runtime/this-firefox` で `.output/side-panel-poc/firefox-mv2/manifest.json` を一時的に読み込む。
2. その拡張の Saved Tabs を開き、アドレスの `app.html` 以降を `launcher.html` に置き換える。「サイドパネルを開く」を押す。起動できない場合は同じ画面のリンクから既存の一覧に戻れる。
3. 同じウィンドウで保存したいタブに移り、「現在のタブを保存（閉じない）」を押す。検索語を残したままドメインとカスタムを切り替え、目的の項目を選ぶ。復元時に一覧から削除する設定も適用される。
4. 試作を終了するには検証用プロファイルで拡張を無効にする。別インストールの通常版とのデータ共有は行わない。

## 権限とデータ

- [Chrome Side Panel API](https://developer.chrome.com/docs/extensions/reference/api/sidePanel?hl=ja) は MV3、Chrome 114 以降。116 以降ではランチャーのタブ ID を取得しておき、クリック時に `chrome.sidePanel.open({ tabId })` を呼ぶ。タブを別ウィンドウに移しても移動先で開く。タブ固有のパネルは設定していないため、同じウィンドウ内でタブを切り替えても共通パネルを使える。追加権限はパネル表示用の `sidePanel` のみ。
- Firefox MV2 は [sidebar_action](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/sidebar_action) と [sidebarAction.open()](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/sidebarAction/open) を使用する。自動起動を無効にし、追加権限は要求しない。
- WXT がパネル用エントリから宣言と権限を生成する。専用設定だけが 2 つの HTML を明示的に登録する。通常版と試作版の生成 manifest を比較し、上記のパネルに関する差分だけであることを確認した。ホスト権限、コンテンツスクリプト、CSP、外部送信先の追加はない。
- 同一インストールのページとパネルは共通の IndexedDB と保存・復元処理を使う。保存には既存の `handleSaveCurrentTabOnly`、復元には保存 ID を使う `openSavedUrl` を利用する。ページの一覧コントローラーは URL 未解決のため、表示には `getSavedTabsPageData`、`loadTabGroupsWithUrls`、`getProjectSearchUrls` を使用する。検索規則、保存時の除外、削除、既存タブへの移動も共通化する。
- 更新通知とフォーカス復帰でデータを読み直し、古い読み取りで新しい表示を上書きしない。パネルが開いている間は検索語を保持し、閉じて開き直すと検索語とモードは初期化する。検索語は端末外に送らない。設定・保存形式・Backup V2 に変更はない。パネルが開いたままになるとタイトルと URL が見え続ける点は共有画面で注意が必要。

## 確認結果

```sh
bun run test:dom src/contexts/saved-tabs/presentation/pages/SavedTabsSidePanel.test.tsx
FIREFOX_EXTENSION_SMOKE=1 TABBIN_E2E_EXTENSION_PATH="$PWD/.output/side-panel-poc/chrome-mv3" \
  bun run e2e e2e/side-panel.extension.spec.ts --project=extension --workers=1
```

- Chromium と Firefox の新規プロファイルで、クリックによる実パネルの起動と閲覧タブを閉じない保存を確認した。Chromium ではランチャーを別ウィンドウに移した後、移動先だけで開くことを `sidePanel.onOpened` で確認した。パネルとページの双方向同期、再保存時の重複防止、閉じて再表示した後の一覧も確認した。Firefox はローカルの検証用ページを実サイドバーから復元した。
- パネル HTML 直開きで両ブラウザの検索とモード切り替えを確認した。Chromium では幅 250・320・450px で横スクロールなし。Tab 移動、Enter 復元、axe、末尾へのスクロール、MV3 worker 停止・再起動を検証した。実際のブラウザ枠で指定できる幅はブラウザに依存する。スクリーンリーダーでの読み上げ、全 OS と旧バージョンは未確認。
- 同一ツリーの通常版に対し、出力ディレクトリ内の非圧縮ファイル合計は Chrome が 27,064 バイト、Firefox が 27,007 バイト増えた。ライセンス等を含み、初回転送量とは異なる。
- Chromium の 250px 幅で合成 URL 1,000 件を使用した。初回の全件表示をテスト側で確認するまで約 169 ms、検索入力から 1 件の結果を確認して描画機会を 2 回待つまで Domain 41 ms、Custom 103 ms。各 1 回の参考値で、テスト操作の待ち時間を含む。両モードの情報を再読込し全行を描画するため、大規模な一覧では処理負荷を検証する必要がある。

## 次の作業候補

1. 既存ページとの比較試験で、保存から復元までの操作回数・所要時間・失敗率を比較し、読み上げと日本語 IME 操作を確認する。
2. 1 万件で初回表示と更新時の負荷を測定し、必要に応じて表示中のモードだけを順次読み込む。
3. 採用時にはブラウザ別の起動導線、権限とプライバシー表示、実パネルの CI、[Academy #919](https://github.com/haruto-yamada1/TABBIN/issues/919) の案内を分けて扱う。
