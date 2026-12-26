import { describe, expect, it } from 'vitest'

import {
  isConversationSearchActive,
  searchConversations,
} from './conversationSearch'
import type { AiChatHistorySearchSource } from './conversationSearch'

const conversation = (
  overrides: Partial<AiChatHistorySearchSource> = {},
): AiChatHistorySearchSource => ({
  id: 'conv-1',
  messages: [{ content: 'React hooks are useful', id: 'm1', role: 'user' }],
  title: 'React chat',
  updatedAt: 100,
  ...overrides,
})

describe('searchConversations', () => {
  it('空クエリや空白だけのクエリでは何も返さない', () => {
    expect(searchConversations([conversation()], '')).toEqual([])
    expect(searchConversations([conversation()], '   ')).toEqual([])
    expect(isConversationSearchActive('')).toBe(false)
    expect(isConversationSearchActive(' react ')).toBe(true)
  })

  it('タイトルと本文の一致を返し、タイトル一致を優先する', () => {
    const results = searchConversations(
      [
        conversation({ id: 'conv-old', updatedAt: 50 }),
        conversation({
          id: 'conv-body',
          messages: [{ content: 'about react', id: 'm2', role: 'assistant' }],
          title: 'Other',
          updatedAt: 200,
        }),
      ],
      'react',
    )
    expect(results.map((r) => r.conversationId)).toEqual([
      'conv-old',
      'conv-body',
    ])
    expect(results[0]?.titleMatch).toBe(true)
    expect(results[1]?.matchedMessageCount).toBe(1)
  })

  it('一致しない会話は除外し、抜粋は上限までに制限する', () => {
    const messages = Array.from({ length: 5 }, (_, index) => ({
      content: `react note ${index}`,
      id: `m${index}`,
      role: 'user' as const,
    }))
    const results = searchConversations(
      [
        conversation({ messages, title: 'Notes' }),
        conversation({ id: 'conv-none', messages: [], title: 'Empty' }),
      ],
      'react',
    )
    expect(results).toHaveLength(1)
    expect(results[0]?.matchedMessageCount).toBe(5)
    expect(results[0]?.excerpts).toHaveLength(3)
  })

  it('大文字小文字と結合文字を正規化して検索する', () => {
    const results = searchConversations(
      [
        conversation({
          messages: [{ content: 'ガクシュウ記録', id: 'm9', role: 'user' }],
          title: 'Study',
        }),
      ],
      'ガクシュウ',
    )
    expect(results).toHaveLength(1)
    const segments = results[0]?.excerpts[0]?.segments ?? []
    expect(segments.some((segment) => segment.isMatch)).toBe(true)
  })

  it('空の本文でも抜粋生成が壊れない', () => {
    const results = searchConversations(
      [conversation({ messages: [{ content: '', id: 'm0', role: 'user' }] })],
      'react',
    )
    expect(results[0]?.matchedMessageCount).toBe(0)
    expect(results[0]?.titleMatch).toBe(true)
  })

  it('連続する空白を畳んで検索し、先頭・末尾の一致でも抜粋を作る', () => {
    const results = searchConversations(
      [
        conversation({
          messages: [
            {
              content: 'hello \t\n  react   world',
              id: 'm-ws',
              role: 'user',
            },
          ],
          title: 'Whitespace',
        }),
      ],
      'react world',
    )
    expect(results).toHaveLength(1)

    const atStart = searchConversations(
      [
        conversation({
          messages: [
            { content: `react${'x'.repeat(100)}`, id: 'm-head', role: 'user' },
          ],
          title: 'Head',
        }),
      ],
      'react',
    )
    const headSegments = atStart[0]?.excerpts[0]?.segments ?? []
    expect(headSegments[0]?.isMatch).toBe(true)

    const atEnd = searchConversations(
      [
        conversation({
          messages: [
            { content: `${'y'.repeat(100)}react`, id: 'm-tail', role: 'user' },
          ],
          title: 'Tail',
        }),
      ],
      'react',
    )
    const tailSegments = atEnd[0]?.excerpts[0]?.segments ?? []
    expect(tailSegments.at(-1)?.isMatch).toBe(true)
  })

  it('長い本文では前後に省略記号付きの抜粋を作る', () => {
    const content = `${'a'.repeat(100)}react${'b'.repeat(100)}`
    const results = searchConversations(
      [
        conversation({
          messages: [{ content, id: 'm-long', role: 'assistant' }],
          title: 'Long',
        }),
      ],
      'react',
    )
    const segments = results[0]?.excerpts[0]?.segments ?? []
    expect(segments.some((segment) => segment.text === '…')).toBe(true)
    expect(segments.some((segment) => segment.isMatch)).toBe(true)
  })
})
