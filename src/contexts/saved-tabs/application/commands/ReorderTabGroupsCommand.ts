/**
 * `ReorderTabGroupsUseCase` の入力。
 *
 * 並び替えた項目の ID だけを、新しい順番で渡す。画面が持つ一覧は検索で
 * 絞り込まれていたり、別の画面での保存より古かったりするため、
 * ドメインの内容は渡さない (#1267)。
 *
 * @example
 * ```ts
 * await useCases.reorderTabGroups({ tabGroupIds: ['group-2', 'group-1'] })
 * ```
 */
export type ReorderTabGroupsCommand = {
  readonly tabGroupIds: readonly string[]
}
