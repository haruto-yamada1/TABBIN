# Context 依存行列（#1192 先行）

| From | 許可する依存（目標） |
| --- | --- |
| Domain | 同一 Context の Domain、承認済み純粋 shared |
| Application | 同一 Context の Domain / Application、承認済み純粋契約 |
| Presentation | Application の契約、同一 Context の Presentation、共通 UI |
| Infrastructure | Domain / Application 契約、技術 adapter |
| Composition | 各層の生成・配線 |
| Entrypoint | Composition、runtime adapter |
| Shared kernel | 業務 Context に依存しない純粋契約 |

Context 間は方向付き public API を使用し、外側の再 export を内側に
許可しない。Legacy Academy も移行前から内向き依存とする。
分類と coverage policy は tools/scripts/ci-contract/coverage-policy.ts
との整合を取る。既存 Context の所有権は #1191 の tracker に従う。

本先行 PR では内側から composition/entrypoint、shared kernel から業務
Context、legacy Academy Domain から外層への直接依存を error とする。
実 graph の全件分類・transitive path・期限付き baseline の計測と ratchet は
未実施。未計測の例外を承認済みとは扱わない。
