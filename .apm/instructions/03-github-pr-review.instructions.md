---
description: 設計担当による Open PR の未対応レビュー調査。
applyTo: "**/*"
---

# GitHub Pull Request review の routing

Open PR の未対応レビュー調査は設計担当が `$github-pr-review` を参照。
CI 失敗・競合単独には使わない。修正の通常 push は承認済み。返信は個別の明示依頼が必要。
