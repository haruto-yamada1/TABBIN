/**
 * 画面に見えている項目だけの並び順を、現在の全体の並びへ反映する (#1267)。
 *
 * 画面は検索で絞り込んだ一部の項目や、少し前に読み込んだ一覧しか
 * 持たないことがある。渡された ID が占めている位置の中だけで順番を
 * 入れ替え、それ以外の項目は位置も含めて残す。
 *
 * - `visibleIds` にない項目は、元の位置に残る
 * - `currentItems` にない ID（別の画面で削除済みなど）は無視する
 *
 * @example
 * ```ts
 * // 現在の並びが a, x, b, y のとき
 * mergeVisibleOrder(currentItems, ['b', 'a'])
 * // => b, x, a, y
 * ```
 */
export const mergeVisibleOrder = <Item extends { readonly id: string }>(
  currentItems: readonly Item[],
  visibleIds: readonly string[],
): Item[] => {
  const itemById = new Map<string, Item>(
    currentItems.map((item) => [item.id, item]),
  )
  const visibleIdSet = new Set(visibleIds)
  const reordered = [...visibleIdSet].flatMap((id) => itemById.get(id) ?? [])
  return currentItems.flatMap((item) =>
    visibleIdSet.has(item.id) ? reordered.splice(0, 1) : [item],
  )
}
