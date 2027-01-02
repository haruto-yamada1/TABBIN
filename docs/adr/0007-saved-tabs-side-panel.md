# ADR 0007　保存したタブをブラウザのサイドパネルで探す

2027-01-01 · [Issue #1019](https://github.com/haruto-yamada1/TABBIN/issues/1019) · [試作 #1365](https://github.com/haruto-yamada1/TABBIN/pull/1365)

## 判断

**Chrome と Firefox の通常ビルドに採用する。** 試作では起動ページの URL を直接入力する必要があった。ツールバーの TABBIN アイコンの右クリックメニューに「サイドパネルを開く」を追加し、閲覧中のタブから開けるようにする。左クリック時の保存範囲やタブを閉じる動作は従来の設定を尊重する。保存先の編集や一括操作には引き続き Saved Tabs を使う。

![カスタムモード。幅 320px の HTML 表示で合成データを検索した結果](assets/0007-side-panel.png)

## 使い方

1. TABBIN アイコンを右クリックし「サイドパネルを開く」を選ぶ。
2. 表示された画面に応じて、次の手順で保存する。
   - パネルが開いた場合は、同じウィンドウで保存したいタブに移り、パネル内の「現在のタブを保存（閉じない）」を押す。
   - 代わりに保存タブ画面が開いた場合は、保存したい元のタブに戻り、ページ上で右クリックして「現在のタブを保存（閉じない）」を選ぶ。
3. キーワードを入力し、必要に応じてドメインモードとカスタムモードを切り替える。開きたい項目を選ぶと、復元後に一覧から削除する設定も適用される。

## 権限とデータ

- [Chrome Side Panel API](https://developer.chrome.com/docs/extensions/reference/api/sidePanel?hl=ja) は MV3、Chrome 114 以降。116 以降ではメニューのクリック元のタブ ID、取得できない場合はウィンドウ ID を使ってユーザー操作中に直接開く。既存の `launcher.html` からはランチャーのタブ ID を指定するので、別ウィンドウに移しても移動先で開く。タブ固有のパネルは設定しない。
- Firefox MV2 は [sidebar_action](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/sidebar_action) と [sidebarAction.open()](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/sidebarAction/open) を使う。自動起動は無効にし、追加権限は要求しない。
- WXT が `src/entrypoints/sidepanel/index.html` を検出し、Chrome にだけ `sidePanel` 権限を追加する。生成された両ブラウザの manifest を照合し、パネルのパスと宣言を厳密に検査する。ホスト権限、コンテンツスクリプト、CSP、外部送信先の追加はない。
- 同一インストールのページとパネルは共通の IndexedDB と保存・復元処理を使う。保存には既存の `handleSaveCurrentTabOnly`、復元には保存 ID を使う `openSavedUrl` を利用する。ページの一覧コントローラーは URL 未解決のため、表示には `getSavedTabsPageData`、`loadTabGroupsWithUrls`、`getProjectSearchUrls` を使用する。検索規則、保存時の除外、削除、既存タブへの移動も共通化する。
- 更新通知とフォーカス復帰でデータを読み直し、古い読み取りで新しい表示を上書きしない。パネルが開いている間は検索語を保持し、閉じて開き直すと検索語とモードは初期化する。検索語は端末外に送らない。設定・保存形式・Backup V2 に変更はない。パネルが開いたままになるとタイトルと URL が見え続ける点は共有画面で注意が必要。

## 通常版の検証方法

```sh
bun run verify:firefox-smoke-environment
bun run build
bun run build:firefox
bun run verify:production-network-policy
bun run test:node src/lib/background/context-menu.test.ts
bun run test:dom src/contexts/saved-tabs/presentation/pages/SavedTabsSidePanel.test.tsx
bun run e2e e2e/side-panel.extension.spec.ts e2e/context-menu-lifecycle.extension.spec.ts --project=extension --workers=1
FIREFOX_EXTENSION_SMOKE=1 bun run test:firefox:smoke e2e/firefox.extension.side-panel.spec.ts
```

Playwright はブラウザ本体の右クリックメニューを直接クリックできないため、メニュー登録、クリックイベントの処理、実パネルの表示を分けて確認する。製品コードにテスト用の起動経路は設けない。

## 試作時の測定記録

- Chromium と Firefox の新規プロファイルで、クリックによる実パネルの起動と閲覧タブを閉じない保存を確認した。Chromium ではランチャーを別ウィンドウに移した後、移動先だけで開くことを `sidePanel.onOpened` で確認した。パネルとページの双方向同期、再保存時の重複防止、閉じて再表示した後の一覧も確認した。Firefox はローカルの検証用ページを実サイドバーから復元した。
- パネル HTML 直開きで両ブラウザの検索とモード切り替えを確認した。Chromium では幅 250・320・450px で横スクロールなし。Tab 移動、Enter 復元、axe、末尾へのスクロール、MV3 worker 停止・再起動を検証した。実際のブラウザ枠で指定できる幅はブラウザに依存する。スクリーンリーダーでの読み上げ、全 OS と旧バージョンは未確認。
- 試作当時の通常版に対し、出力ディレクトリ内の非圧縮ファイル合計は Chrome が 27,064 バイト、Firefox が 27,007 バイト増えた。ライセンス等を含み、初回転送量とは異なる。
- Chromium の 250px 幅で合成 URL 1,000 件を使用した。初回の全件表示をテスト側で確認するまで約 169 ms、検索入力から 1 件の結果を確認して描画機会を 2 回待つまで Domain 41 ms、Custom 103 ms。各 1 回の参考値で、テスト操作の待ち時間を含む。両モードの情報を再読込し全行を描画するため、大規模な一覧では処理負荷を検証する必要がある。

## 次の作業候補

1. 既存ページとの比較試験で、保存から復元までの操作回数・所要時間・失敗率を比較し、読み上げと日本語 IME 操作を確認する。
2. 1 万件で初回表示と更新時の負荷を測定し、必要に応じて表示中のモードだけを順次読み込む。
3. [Academy #919](https://github.com/haruto-yamada1/TABBIN/issues/919) に使い方を追加する。
