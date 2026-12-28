# Context 依存行列（#1192）

正は [ADR 0006](../adr/0006-dependency-allowlist.md)。本書は要約であり、
判断・例外運用・棚卸し結果は ADR を参照する。

| From           | 許可する依存                                                                                        |
| -------------- | --------------------------------------------------------------------------------------------------- |
| Domain         | 同一 Context の Domain、shared kernel、承認済み pure shared                                         |
| Application    | 同一 Context の Domain / Application、他 Context の public API、shared kernel、承認済み pure shared |
| Presentation   | Application の契約、同一 Context の Presentation、共通 UI                                           |
| Infrastructure | Domain / Application 契約、技術 adapter                                                             |
| Composition    | 各層の生成・配線                                                                                    |
| Entrypoint     | Composition、runtime adapter                                                                        |
| Shared kernel  | 業務 Context に依存しない純粋契約                                                                   |
| pure shared    | 業務 Context / feature に依存しない                                                                 |

Context 間は方向付き public API を使用し、public-api の再 export は
Domain / Application の面に限る。Legacy Academy も移行前から同じ行列を
個別ルールで適用する。分類と coverage policy は
tools/scripts/ci-contract/coverage-policy.ts との整合を取る。
既存 Context の所有権は #1191 の tracker に従う。

Context の 4 層は許可リスト化済み（許可集合外の `src/` 依存は
error）。内側から composition/entrypoint、shared kernel から業務
Context、pure shared から業務コード、production から test fixture への
依存も error とする。移行例外は
`src/lib/architecture/architecture-exception-baseline.ts` に理由・期限・
割当 Issue 付きで列挙し、初期の 5 辺以外の追加は CI で拒否する。
