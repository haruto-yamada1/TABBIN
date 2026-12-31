# Chrome Web Store への承認付き配布

GitHub Release に登録済みの Chrome ZIP を照合し、承認後に既存の拡張へアップロードする。
ワークフローは [chrome-web-store.yml](../../.github/workflows/chrome-web-store.yml)、
処理は [chromeWebStore.ts](../../tools/release/chromeWebStore.ts) と
[githubRelease.ts](../../tools/release/githubRelease.ts) にある。
新規拡張の登録と Firefox の配布は対象外。

## 安全のための境界

- 起動は `develop` からの手動実行だけ。PR や Release の作成では動かない。
- 既定の操作は `status`（読み取り専用）。
- アップロードと審査提出は、別々の GitHub Environment で承認する。
- 審査提出は `STAGED_PUBLISH` で行う。審査を通過しても自動公開せず、
  本人が Developer Dashboard で公開する。
- 長期の鍵や refresh token は保存しない。承認後の job だけが30分有効の token を得る。
- 照合に失敗した ZIP は送らない。別の成果物への切り替えもしない。
- アップロードと審査提出の要求は自動で再送しない。

## 初回設定

リポジトリには実際の ID やメールアドレスを書かない。
以下の設定が終わるまで、ワークフローは照合の段階で失敗する。

### Google Cloud と Chrome Web Store

1. 公開者の Google アカウントで2段階認証を有効にしておく。API での更新にも必要。
2. Google Cloud のプロジェクトで次の API を有効にする。
   - Chrome Web Store API
   - 短命 token の発行に使う IAM API、Cloud Resource Manager API、
     IAM Service Account Credentials API、Security Token Service API
3. 専用のサービスアカウントを作る。プロジェクトの権限と JSON 鍵は付けない。
4. Developer Dashboard の Account に、そのメールアドレスを登録する。
   登録できるのは公開者ごとに1つだけで、公開者が持つすべての拡張を操作できる。
5. Workload Identity Federation で GitHub の OIDC provider を作り、次の条件を付ける。
   `<リポジトリ ID>` は `gh api repos/haruto-yamada1/TABBIN --jq .id` で確認する。

   ```text
   assertion.repository_id == '<リポジトリ ID>' &&
   assertion.ref == 'refs/heads/develop' &&
   assertion.event_name == 'workflow_dispatch' &&
   assertion.environment in ['chrome-web-store-upload', 'chrome-web-store-publish']
   ```

6. その連携元だけに、サービスアカウントの `roles/iam.workloadIdentityUser` を付ける。

### GitHub Environment

`chrome-web-store-upload` と `chrome-web-store-publish` の両方に設定する。

- Required reviewers に承認者を登録する。
- Deployment branches and tags は Selected branches and tags を選び、ブランチ `develop` だけを登録する。
  Protected branches only は使わない。
- 管理者による保護の迂回を無効にする。
- 承認者が実行者本人だけの場合、Prevent self-review は有効にできない。
  有効にすると誰も承認できなくなる。
- 次の値を Environment の variables に登録する。リポジトリ全体の variables には置かない。

| 名前                             | 内容                                      |
| -------------------------------- | ----------------------------------------- |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | OIDC provider の完全なリソース名          |
| `GCP_SERVICE_ACCOUNT`            | サービスアカウントのメールアドレス        |
| `CWS_PUBLISHER_ID`               | Developer Dashboard の設定にある公開者 ID |

GitHub は存在しない環境を保護なしで自動作成する。そのため、照合 job は、承認者があることと
許可されたブランチが `develop` だけであることを毎回確認し、違えば停止する。

## 実行

Actions の「Chrome Web Store」を `develop` で開き、`mode` と `tag`（例: `2.1.0`）を指定する。

| mode                | 承認 | 動作                                         |
| ------------------- | ---- | -------------------------------------------- |
| `status`            | 1回  | 公開中・提出中の version を読む              |
| `upload`            | 1回  | 下書きをアップロードする。審査には出さない   |
| `upload-and-submit` | 2回  | アップロード後、別の承認を得て審査へ提出する |

初回は `status`、`upload`、`upload-and-submit` の順に試す。
読み取りの成功だけでは書き込み権限を確認できない。

承認の前に次を確認する。

- アップロード: 照合 job の summary にある version、commit、ZIP の SHA-256
- 審査提出: 上の値に加え、Developer Dashboard の下書きの version と掲載情報。
  API には下書きの version を返す項目がないため、画面での確認を省略しない

各 job の summary に version、commit、SHA-256、審査状態、Release と公開ページの URL が残る。
審査の経過は `status` を実行して確認する。GitHub Release があることは、
ストアで公開済みであることを意味しない。

## 照合の内容

- 公開済みの正式な Release で、ZIP と build metadata がちょうど1個ずつある
- tag の commit が metadata の `gitSha` と一致し、`develop` か `main` に含まれる
- tag、metadata、ZIP の manifest の version が一致する
- ZIP の SHA-256 が metadata と一致し、GitHub の digest があればそれとも一致する
- 承認後に取得し直した ZIP の SHA-256 が、承認前と一致する

成果物が添付されていない Release は使えない。

## 失敗したとき

| 表示・状況                | 対応                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------ |
| 照合の不一致              | 送信されていない。Release の成果物を調査する。上書きで合わせない                           |
| 権限がない（401 / 403）   | サービスアカウントの登録、公開者 ID、API の有効化、連携条件を確認する                      |
| 二重提出を避けるため停止  | 審査の完了を待つか、Dashboard で提出を取り消してから再実行する                             |
| HTTP 429                  | 読み取りは自動で待って再試行する。送信が拒否された場合は、時間を置いて `status` から始める |
| 結果を確認できない        | 受理された可能性がある。再実行せず、`status` と Dashboard を確認する                       |
| 処理が時間内に終わらない  | `status` で完了を確認する。`IN_PROGRESS` の間は新しいアップロードをしない                  |
| 想定外の version が提出中 | Dashboard で提出を取り消し、下書きを確認する                                               |
| 審査で却下                | 理由は Dashboard で確認する。修正版は新しい version の Release から提出する                |
| 審査提出の job だけが失敗 | その job を再実行できる。同じ version が提出済みなら何も送らず終了する                     |

## 手動公開への切り替え

自動化を使えないときは [リリース手順](../release.md#chrome-ウェブストアへの公開) の手動の手順で提出する。
先に実行中のワークフローを止め、Dashboard で二重提出がないことを確認する。
使う ZIP は同じ GitHub Release のもので、SHA-256 を metadata と照合する。

## 公式資料

- [Chrome Web Store API の使い方](https://developer.chrome.com/docs/webstore/using-api)
- [サービスアカウント](https://developer.chrome.com/docs/webstore/service-accounts)
- [fetchStatus](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/fetchStatus)
- [upload](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/media/upload)
- [publish](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/publish)
- [google-github-actions/auth](https://github.com/google-github-actions/auth)
- [Google Cloud の Workload Identity Federation](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines)
- [GitHub Environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)
