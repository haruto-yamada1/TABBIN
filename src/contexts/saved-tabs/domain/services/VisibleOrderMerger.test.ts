import { describe, expect, it } from 'vitest'

import { mergeVisibleOrder } from './VisibleOrderMerger'

describe('mergeVisibleOrder', () => {
  it.each([
    {
      current: ['a', 'b', 'c'],
      expected: ['c', 'a', 'b'],
      name: '全項目を渡すと、その順番になる',
      visible: ['c', 'a', 'b'],
    },
    {
      current: ['a', 'x', 'b', 'y'],
      expected: ['b', 'x', 'a', 'y'],
      name: '渡されなかった項目は元の位置に残る',
      visible: ['b', 'a'],
    },
    {
      current: ['a', 'b', 'c'],
      expected: ['c', 'b', 'a'],
      name: '現在の並びにない ID は追加しない',
      visible: ['c', 'deleted', 'a'],
    },
    {
      current: ['a', 'b', 'c'],
      expected: ['b', 'a', 'c'],
      name: '重複した ID は最初の位置だけを使う',
      visible: ['b', 'a', 'b'],
    },
    {
      current: ['a', 'b'],
      expected: ['a', 'b'],
      name: '空の並び順では何も変えない',
      visible: [],
    },
  ])('$name', ({ current, expected, visible }) => {
    const items = current.map((id) => ({ id, label: `${id} label` }))
    const before = structuredClone(items)

    expect(mergeVisibleOrder(items, visible)).toEqual(
      expected.map((id) => ({ id, label: `${id} label` })),
    )
    expect(items).toEqual(before)
  })
})
