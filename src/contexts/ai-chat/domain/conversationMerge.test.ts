import { describe, expect, it } from 'vitest'

import { mergeConversation } from './conversationMerge'

const message = (id: string, content = id) => ({ content, id })
const conversation = (
  messages: { content: string; id: string }[],
  overrides: { createdAt?: number; title?: string; updatedAt?: number } = {},
) => ({
  createdAt: 1,
  id: 'conversation',
  messages,
  title: 'Title',
  updatedAt: 1,
  ...overrides,
})

describe('mergeConversation', () => {
  it('他の画面が追加したメッセージを、保存済みの位置関係のまま残す', () => {
    const known = conversation([message('q1'), message('a1')])
    const merged = mergeConversation({
      lastKnown: known,
      next: conversation([message('q1'), message('a1'), message('q3')], {
        updatedAt: 3,
      }),
      stored: conversation(
        [message('q1'), message('a1'), message('q2'), message('a2')],
        { updatedAt: 2 },
      ),
    })
    expect(merged.messages.map(({ id }) => id)).toEqual([
      'q1',
      'a1',
      'q2',
      'a2',
      'q3',
    ])
    expect(merged.updatedAt).toBe(3)
  })

  it('この画面で変えていないメッセージは、他の画面の更新や削除を優先する', () => {
    const merged = mergeConversation({
      lastKnown: conversation([message('q1'), message('a1', ''), message('x')]),
      next: conversation([
        message('q1'),
        message('a1', ''),
        message('x'),
        message('q2'),
      ]),
      stored: conversation([message('q1'), message('a1', 'Done')], {
        createdAt: 5,
        title: 'Renamed',
        updatedAt: 9,
      }),
    })
    expect(merged).toEqual({
      createdAt: 5,
      id: 'conversation',
      messages: [message('q1'), message('a1', 'Done'), message('q2')],
      title: 'Renamed',
      updatedAt: 9,
    })
  })

  it('この画面で消したメッセージは消し、変更したメッセージは残す', () => {
    const merged = mergeConversation({
      lastKnown: conversation([message('q1'), message('a1'), message('a2')]),
      next: conversation([message('q1'), message('a2', 'Changed')], {
        title: 'Next',
      }),
      stored: conversation([message('q1'), message('a1')]),
    })
    expect(merged.messages).toEqual([message('q1'), message('a2', 'Changed')])
    expect(merged.title).toBe('Next')
  })

  it.each([
    { conflictWinner: 'screen' as const, expected: 'Screen' },
    { conflictWinner: 'stored' as const, expected: 'Stored' },
  ])(
    '同じメッセージが両方で変わったら $conflictWinner を残す',
    ({ conflictWinner, expected }) => {
      const merged = mergeConversation({
        conflictWinner,
        lastKnown: conversation([message('a1', '')]),
        next: conversation([message('a1', 'Screen')]),
        stored: conversation([message('a1', 'Stored')]),
      })
      expect(merged.messages).toEqual([message('a1', expected)])
    },
  )

  it('確認済みの内容がなければ、両方のメッセージを残す', () => {
    const merged = mergeConversation({
      lastKnown: undefined,
      next: conversation([message('b')], { title: 'Next' }),
      stored: conversation([message('a')]),
    })
    expect(merged.messages.map(({ id }) => id)).toEqual(['a', 'b'])
    expect(merged.title).toBe('Next')
  })
})
