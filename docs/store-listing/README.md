# Chrome ウェブストアの掲載資料

ストアに載せる文章、画像、動画の原本です。公開操作は、ストアの権限を持つ本人が行います。

- 掲載文: [日本語](ja.md) / [English](en.md)
- 画像: [日本語](images/ja/) / [English](images/en/)
- 動画案: [日本語](video/demo.ja.mp4) / [English](video/demo.en.mp4)（字幕は同じ場所の `.vtt`）

**画像、動画、掲載文は `develop` の画面と機能に合わせています。次の版の公開と同時に反映してください。**
公開中の 2.0.20 には、保存前の確認画面と現在のデザインが入っていません。

## 現在の掲載との差

2026-12-31 に[公開ページ](https://chromewebstore.google.com/detail/tabbin/dljblklbpmoocinnlcejeokopmfoldaj)を確認しました。

| 項目       | 現在                                       | 変更案                                                     |
| ---------- | ------------------------------------------ | ---------------------------------------------------------- |
| 概要       | 「整理・分類する拡張機能」という機能の説明 | 保存して閉じる、自動で整理、検索して開く、という流れを示す |
| 詳細な説明 | 対象者と機能一覧を記載                     | 困りごと、3段階の使い方、データ、権限の順に並べ替える      |
| 画像       | 4 枚（内容と言語別の設定は未確認）         | 日英各 4 枚。下の表の順で登録する                          |
| 動画       | サムネイルが 2 件（内容は未確認）          | 約 30 秒の動画案を用意                                     |
| カテゴリ   | ツール                                     | 機能と UI                                                  |
| 対応言語   | 日本語、英語                               | 変更なし                                                   |
| データ申告 | ユーザーデータを収集も使用もしない         | 公開前に再確認（下の「データ申告」を参照）                 |

カテゴリは、公式の説明で「Functionality & UI」の例にタブ管理が挙がっています。
「Tools」は、ほかの分類に当てはまらないものの置き場です（[Best Practices](https://developer.chrome.com/docs/webstore/best-practices)）。

## 誰に何を伝えるか

| 対象                    | 伝えること                               | 対応する画像                     |
| ----------------------- | ---------------------------------------- | -------------------------------- |
| タブが多い人            | まとめて閉じても、ドメイン別に残る       | `01-domain.png`                  |
| 調べものをまとめる人    | カテゴリに分け、キーワードで見つけられる | `02-search.png`                  |
| 仕事の URL を分類する人 | サイトをまたいでプロジェクトにまとまる   | `03-projects.png`                |
| 導入前に不安がある人    | データを自分でバックアップできる         | `04-options.png`、説明文のデータ |

画像は実際の拡張機能を撮ったものです。保存データは架空で、URL は予約済みの `.example` だけを使っています。

## 動画案（約 30 秒）

| 秒    | 画面                                     |
| ----- | ---------------------------------------- |
| 0–5   | 10 個のタブが並ぶ                        |
| 5–10  | 保存するタブを確認する                   |
| 10–13 | 10 個を保存し、元のタブが閉じる          |
| 13–19 | ドメイン別の一覧を開く                   |
| 19–25 | 「京都」で検索し、3 件に絞る             |
| 25–31 | 1 件を開く。タブは背景で開き、切り替える |

使い捨てプロファイルで実際の拡張機能を動かし、ウィンドウ全体を録画したデモです。タブと URL は架空です。
保存範囲は、初期設定の「同じドメイン」から「ウィンドウのすべてのタブ」に変えています。
アイコンのクリックは自動操作のため画面に映りません。YouTube の説明欄には次の一文を入れます。

> 架空のタブを使ったデモです。保存範囲は「ウィンドウのすべてのタブ」に設定しています。
>
> Demo with fictional tabs. The save scope is set to "Save all tabs in the window".

アイコンをクリックする場面も見せたい場合は、[Academy のネイティブ録画](../../tools/academy/recording/README.md)で
撮った素材を使えます。既存の Academy 動画は以前のデザインなので、混ぜずに撮り直します。

## 撮り直し

画面を変えたら、公開前に撮り直して目視で確認します。動画には Linux の Xvfb と FFmpeg が必要です。

```bash
bun run build
bun tools/store-listing/capture.ts
xvfb-run -a -s "-screen 0 1280x720x24" bun tools/store-listing/record.ts
```

動画は末尾に `ja` か `en` を付けると、片方だけ撮れます。
Playwright 同梱の Chromium を使えない場合は、`CHROMIUM_EXECUTABLE_PATH` で実行ファイルを指定します。

## データ申告

ストアの申告は、プライバシー文書と実際の動作の両方に一致させる必要があります
（[Listing Requirements](https://developer.chrome.com/docs/webstore/program-policies/listing-requirements)）。
公式 FAQ は、端末内だけで処理や保存をする場合も、データの扱いを開示するよう求めています
（[User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)）。

TABBIN は URL、タイトル、AI チャットの会話を端末内に保存し、AI 機能では Ollama に渡します。
現在の「収集も使用もしない」という申告のままでよいかは、この文書では判断していません。
本人がダッシュボードの設問と定義を読んで決めます。

「単一用途」と権限の理由の入力案です。内容は [PRIVACY.md](../../PRIVACY.md) に合わせています。

| 項目                                | 入力案                                                                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 単一用途                            | Save open browser tabs, organize them, and reopen them later.                                                               |
| `tabs`                              | Reads the title, URL, and favicon of tabs the user saves, closes saved tabs, and opens saved URLs.                          |
| `storage`                           | Stores user settings and interface state on the device.                                                                     |
| `unlimitedStorage`                  | Protects locally saved tabs from browser storage eviction.                                                                  |
| `contextMenus`                      | Adds right-click commands for saving tabs and opening the side panel.                                                       |
| `sidePanel` (Chrome)                | Lets users save the current tab, search saved tabs and reopen them alongside the page they are viewing.                     |
| `alarms`                            | Runs scheduled checks for expired tabs and optional review reminders.                                                       |
| `notifications`                     | Shows save results, expiry notices, and optional review reminders.                                                          |
| `localhost` / `127.0.0.1`           | Connects to Ollama on the user's computer when the user uses an AI feature.                                                 |
| `scripting`、サイトアクセス（任意） | Requested only when the user turns on the saved-page mark or link saving. Used to update page titles and read chosen links. |
| リモートコード                      | 使用しない                                                                                                                  |

## 公開手順

1. 次の版を準備する PR で、`src/locales/ja.json` と `src/locales/en.json` の `extensionDescription` を掲載文の「概要」に変える。
   この文は配布物に入るため、`bun run release:check` を通してから commit する。
2. 公開する commit で画像と動画を撮り直し、個人情報、実在の URL、画面にない機能が入っていないか見る。
3. [リリース手順](../release.md#chrome-ウェブストアへの公開)に沿って ZIP をアップロードする。
4. 日本語と英語それぞれに、詳細な説明と画像 4 枚を登録する。既存の動画を残すかもここで決める。
   動画案を使う場合は YouTube に上げ、URL を登録する。
5. カテゴリ、データ申告、権限の理由、プライバシーポリシーの URL を確認する。
   PRIVACY.md は `main` を指しているため、先に `main` へ反映しておく。
6. 下の観測表に変更前の値を書き、本人が審査へ提出する。
7. 公開後、日本語と英語の公開ページを開き、文章、画像、リンクを確認する。

サイズは 2026-12-31 時点の[公式の画像要件](https://developer.chrome.com/docs/webstore/images)に合わせています。

| 素材               | 要件                                         | 用意したもの                  |
| ------------------ | -------------------------------------------- | ----------------------------- |
| 概要               | 132 文字以内、書式なし                       | 日英とも範囲内                |
| スクリーンショット | 1280×800 か 640×400、1〜5 枚、余白と角丸なし | 1280×800 の PNG を日英各 4 枚 |
| 小さい宣伝画像     | 440×280、任意、言語別の設定は不可            | なし。登録済みか本人が確認    |
| 動画               | YouTube の URL、任意                         | 1280×720 の MP4 と字幕        |

小さい宣伝画像がない拡張機能は、ある拡張機能より後ろに並ぶと公式に説明されています。
未登録なら、文字を入れない画像を別途用意する価値があります。

## 公開後の観測

ダッシュボードの数値を、公開前の 28 日間と公開後の 28 日間で比べます。
拡張機能に計測コードは追加しません。指標の意味は[公式の説明](https://developer.chrome.com/docs/webstore/metrics)にあります。

| 指標                          | 場所                  | 公開前 28 日 | 公開後 28 日 |
| ----------------------------- | --------------------- | ------------ | ------------ |
| 表示回数（Impressions）       | Impressions           |              |              |
| 掲載ページの閲覧数            | Impressions           |              |              |
| インストール数                | Installs & uninstalls |              |              |
| アンインストール数            | Installs & uninstalls |              |              |
| 閲覧率（閲覧 ÷ 表示）         | 計算                  |              |              |
| インストール率（導入 ÷ 閲覧） | 計算                  |              |              |
| 週間ユーザー数                | Users                 |              |              |

2026-12-31 の公開ページでは、ユーザー数 10、評価 0 件でした。
この規模では数人の差で率が大きく動くため、率だけで成否を決めず、件数も一緒に見ます。
検索以外からの流入を分けたいときは、リンクに `utm_source` などを付けます。個人を特定する値は入れません。
