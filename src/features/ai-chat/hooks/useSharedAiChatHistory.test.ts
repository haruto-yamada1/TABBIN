// @tabbin-test-environment dom
// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type * as ConversationHistoryModule from '@/features/ai-chat/lib/conversation-history'

const mocked = vi.hoisted(() => ({
  interruptedResponse: 'interrupted',
  loadConversationHistory: vi.fn(),
  readStoredConversations: vi.fn(),
  saveConversationHistory: vi.fn(),
  subscribeConversationHistory: vi.fn(),
}))

vi.mock('@/features/i18n/context/I18nProvider', () => ({
  useI18n: () => ({
    language: 'ja',
    t: (key: string) =>
      (
        {
          'aiChat.history.startPrompt': '新しい会話を始めてください',
          'aiChat.interruptedResponse': mocked.interruptedResponse,
          'aiChat.newConversation': '新しい会話',
        } satisfies Record<string, string>
      )[key] ?? key,
  }),
}))

vi.mock('@/features/ai-chat/lib/conversation-history', async () => {
  const actual = await vi.importActual<typeof ConversationHistoryModule>(
    '@/features/ai-chat/lib/conversation-history',
  )
  const buildConversationTitle = (messages: { content: string }[]) => {
    const content = messages[0]?.content
    if (!content) {
      return '新しい会話'
    }
    return content
  }
  return {
    ...actual,
    buildConversationTitle,
    createConversationRecord: ({
      id = 'new-conversation',
      messages = [],
      now = 10,
    }: {
      id?: string
      messages?: {
        content: string
        id: string
        role: 'assistant' | 'user'
      }[]
      now?: number
    } = {}) => ({
      createdAt: now,
      id,
      messages,
      title: buildConversationTitle(messages),
      updatedAt: now,
    }),
    loadConversationHistory: mocked.loadConversationHistory,
    readStoredConversations: mocked.readStoredConversations,
    saveConversationHistory: mocked.saveConversationHistory,
    subscribeConversationHistory: mocked.subscribeConversationHistory,
  }
})

import {
  resolveCurrentConversationId,
  resolveNextActiveConversationId,
  useSharedAiChatHistory,
} from './useSharedAiChatHistory'

describe('useSharedAiChatHistory', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.interruptedResponse = 'interrupted'
    mocked.loadConversationHistory.mockResolvedValue({
      activeConversationId: 'conversation-1',
      conversations: [
        {
          createdAt: 1,
          id: 'conversation-1',
          messages: [
            {
              content: '最初の会話',
              id: 'message-1',
              role: 'user',
            },
          ],
          title: '最初の会話',
          updatedAt: 1,
        },
        {
          createdAt: 2,
          id: 'conversation-2',
          messages: [
            {
              content: '別の会話',
              id: 'message-2',
              role: 'user',
            },
          ],
          title: '別の会話',
          updatedAt: 2,
        },
      ],
    })
    mocked.saveConversationHistory.mockResolvedValue({
      deletedElsewhereIds: [],
    })
    mocked.subscribeConversationHistory.mockReturnValue(() => {})
  })

  it('resolveNextActiveConversationId は削除対象外なら現在の会話を維持する', () => {
    expect(
      resolveNextActiveConversationId({
        activeConversationId: 'conversation-1',
        currentActiveConversationId: 'conversation-1',
        deletedConversationId: 'conversation-2',
        nextConversations: [
          {
            createdAt: 1,
            id: 'conversation-3',
            messages: [],
            title: 'Third',
            updatedAt: 1,
          },
        ],
        pendingConversationId: 'pending-conversation',
      }),
    ).toBe('conversation-1')
  })

  it('resolveCurrentConversationId は選択状態が未初期化なら履歴側の active id を使う', () => {
    expect(
      resolveCurrentConversationId(null, 'conversation-from-history'),
    ).toBe('conversation-from-history')
    expect(
      resolveCurrentConversationId('conversation-selected', 'conversation-old'),
    ).toBe('conversation-selected')
  })

  it('新しい会話クリックだけでは保存せず、最初のメッセージで履歴化する', async () => {
    const { result } = renderHook(() => useSharedAiChatHistory())

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    act(() => {
      result.current.createConversation()
    })

    expect(mocked.saveConversationHistory).not.toHaveBeenCalled()
    expect(result.current.activeConversation?.title).toBe('新しい会話')
    expect(result.current.historyItems).toHaveLength(2)
    expect(result.current.historyItems.map((item) => item.id)).toStrictEqual([
      'conversation-2',
      'conversation-1',
    ])

    act(() => {
      result.current.updateMessages([
        {
          content: '   ',
          id: 'message-blank',
          role: 'user',
        },
      ])
    })
    expect(mocked.saveConversationHistory).not.toHaveBeenCalled()

    act(() => {
      result.current.updateMessages([
        {
          content: '朝確認したいタブを教えて',
          id: 'message-1',
          role: 'user',
        },
      ])
    })

    await waitFor(() => {
      expect(mocked.saveConversationHistory).toHaveBeenCalledWith({
        activeConversationId: 'new-conversation',
        put: [
          {
            conversation: expect.objectContaining({
              id: 'new-conversation',
              title: '朝確認したいタブを教えて',
            }),
          },
        ],
      })
    })
    expect(result.current.historyItems.map((item) => item.id)).toStrictEqual([
      'new-conversation',
      'conversation-2',
      'conversation-1',
    ])
  })

  it('新規会話の開始と完了が連続しても履歴を重複追加しない', async () => {
    const { result } = renderHook(() => useSharedAiChatHistory())

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    act(() => {
      result.current.createConversation()
    })

    await waitFor(() => {
      expect(result.current.activeConversation?.id).toBe('new-conversation')
    })

    act(() => {
      result.current.updateMessages([
        {
          content: '朝確認したいタブを教えて',
          id: 'message-1',
          role: 'user',
        },
        {
          content: '',
          id: 'message-2',
          isStreaming: true,
          role: 'assistant',
        },
      ])
      result.current.updateMessages([
        {
          content: '朝確認したいタブを教えて',
          id: 'message-1',
          role: 'user',
        },
        {
          content: '朝の確認候補は 3 件あります',
          id: 'message-2',
          role: 'assistant',
        },
      ])
    })

    await waitFor(() => {
      expect(mocked.saveConversationHistory).toHaveBeenCalledTimes(2)
    })

    // 2回目は、1回目で保存した内容からの更新として保存する。
    expect(mocked.saveConversationHistory).toHaveBeenLastCalledWith({
      activeConversationId: 'new-conversation',
      put: [
        {
          conversation: expect.objectContaining({
            id: 'new-conversation',
            messages: [
              {
                content: '朝確認したいタブを教えて',
                id: 'message-1',
                role: 'user',
              },
              {
                content: '朝の確認候補は 3 件あります',
                id: 'message-2',
                role: 'assistant',
              },
            ],
            title: '朝確認したいタブを教えて',
          }),
          lastKnown: expect.objectContaining({
            id: 'new-conversation',
            messages: [
              expect.objectContaining({ id: 'message-1' }),
              expect.objectContaining({ id: 'message-2', isStreaming: true }),
            ],
          }),
        },
      ],
    })
    expect(result.current.historyItems.map((item) => item.id)).toStrictEqual([
      'new-conversation',
      'conversation-2',
      'conversation-1',
    ])
  })

  it('履歴選択と既存会話更新を保存する', async () => {
    const { result } = renderHook(() => useSharedAiChatHistory())

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    act(() => {
      result.current.selectConversation('conversation-2')
    })

    await waitFor(() => {
      expect(mocked.saveConversationHistory).toHaveBeenCalledWith({
        activeConversationId: 'conversation-2',
      })
    })
    await waitFor(() => {
      expect(result.current.activeConversation?.id).toBe('conversation-2')
    })

    act(() => {
      result.current.updateMessages([
        {
          content: '保存済みタブの傾向を教えて',
          id: 'message-3',
          role: 'user',
        },
      ])
    })

    await waitFor(() => {
      expect(mocked.saveConversationHistory).toHaveBeenLastCalledWith({
        activeConversationId: 'conversation-2',
        put: [
          {
            conversation: expect.objectContaining({
              id: 'conversation-2',
              messages: [
                {
                  content: '保存済みタブの傾向を教えて',
                  id: 'message-3',
                  role: 'user',
                },
              ],
              title: '保存済みタブの傾向を教えて',
            }),
            lastKnown: expect.objectContaining({
              id: 'conversation-2',
              title: '別の会話',
            }),
          },
        ],
      })
    })

    await waitFor(() => {
      expect(result.current.historyItems.map((item) => item.id)).toStrictEqual([
        'conversation-2',
        'conversation-1',
      ])
    })
  })

  it('最近の会話を updatedAt の降順で並べる', async () => {
    const { result } = renderHook(() => useSharedAiChatHistory())

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.historyItems.map((item) => item.id)).toStrictEqual([
      'conversation-2',
      'conversation-1',
    ])

    act(() => {
      result.current.selectConversation('conversation-1')
    })
    await waitFor(() => {
      expect(result.current.activeConversation?.id).toBe('conversation-1')
    })

    act(() => {
      result.current.updateMessages([
        {
          content: 'あとで読み返したいタブを整理して',
          id: 'message-4',
          role: 'user',
        },
      ])
    })

    await waitFor(() => {
      expect(mocked.saveConversationHistory).toHaveBeenLastCalledWith({
        activeConversationId: 'conversation-1',
        put: [
          {
            conversation: expect.objectContaining({
              id: 'conversation-1',
              title: 'あとで読み返したいタブを整理して',
            }),
            lastKnown: expect.objectContaining({
              id: 'conversation-1',
              title: '最初の会話',
            }),
          },
        ],
      })
    })

    expect(result.current.historyItems.map((item) => item.id)).toStrictEqual([
      'conversation-1',
      'conversation-2',
    ])
    expect(result.current.historyItems[0]).toMatchObject({
      id: 'conversation-1',
      messages: [
        {
          content: 'あとで読み返したいタブを整理して',
          id: 'message-4',
          role: 'user',
        },
      ],
      title: 'あとで読み返したいタブを整理して',
      updatedAt: expect.any(Number),
    })
  })

  it('同じ更新時刻の会話は作成時刻とIDで安定して並べる', async () => {
    mocked.loadConversationHistory.mockResolvedValue({
      activeConversationId: 'conversation-a',
      conversations: [
        {
          createdAt: 1,
          id: 'conversation-a',
          messages: [],
          title: 'A',
          updatedAt: 10,
        },
        {
          createdAt: 2,
          id: 'conversation-b',
          messages: [],
          title: 'B',
          updatedAt: 10,
        },
        {
          createdAt: 2,
          id: 'conversation-c',
          messages: [],
          title: 'C',
          updatedAt: 10,
        },
      ],
    })

    const { result } = renderHook(() => useSharedAiChatHistory())

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.historyItems.map((item) => item.id)).toStrictEqual([
      'conversation-c',
      'conversation-b',
      'conversation-a',
    ])
  })

  it('保存済み active id が履歴に存在しない場合は最新の会話を表示する', async () => {
    mocked.loadConversationHistory.mockResolvedValue({
      activeConversationId: 'missing-conversation',
      conversations: [
        {
          createdAt: 1,
          id: 'conversation-old',
          messages: [],
          title: '古い会話',
          updatedAt: 1,
        },
        {
          createdAt: 2,
          id: 'conversation-new',
          messages: [],
          title: '新しい会話',
          updatedAt: 2,
        },
      ],
    })

    const { result } = renderHook(() => useSharedAiChatHistory())

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.activeConversation?.id).toBe('conversation-new')
    expect(
      result.current.historyItems.map((item) => item.isActive),
    ).toStrictEqual([false, false])
  })

  it('ロード完了前に unmount されたら状態更新しない', async () => {
    let resolveHistory:
      | ((
          value: Awaited<ReturnType<typeof mocked.loadConversationHistory>>,
        ) => void)
      | undefined
    mocked.loadConversationHistory.mockReturnValue(
      new Promise((resolve) => {
        resolveHistory = resolve
      }),
    )

    const { result, unmount } = renderHook(() => useSharedAiChatHistory())

    expect(result.current.isLoading).toBe(true)
    unmount()

    await act(async () => {
      resolveHistory?.({
        activeConversationId: 'conversation-1',
        conversations: [],
      })
    })

    expect(mocked.saveConversationHistory).not.toHaveBeenCalled()
  })

  it('履歴ロード失敗をUI向けerror stateとして返す', async () => {
    mocked.loadConversationHistory.mockRejectedValueOnce(
      new Error('IndexedDB unavailable'),
    )

    const { result } = renderHook(() => useSharedAiChatHistory())

    await waitFor(() => {
      expect(result.current).toMatchObject({
        activeConversation: null,
        historyError: 'load',
        isLoading: false,
      })
    })
    expect(mocked.saveConversationHistory).not.toHaveBeenCalled()
  })

  it('履歴保存失敗をUI向けerror stateとして返す', async () => {
    mocked.saveConversationHistory.mockRejectedValueOnce(
      new Error('revision conflict'),
    )
    const { result } = renderHook(() => useSharedAiChatHistory())

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })
    act(() => {
      result.current.selectConversation('conversation-2')
    })

    await waitFor(() => {
      expect(result.current).toMatchObject({ historyError: 'save' })
    })
  })

  it('連続した履歴保存を直列化する', async () => {
    let resolveFirstSave: (() => void) | undefined
    mocked.saveConversationHistory
      .mockImplementationOnce(async () => {
        await new Promise<void>((resolve) => {
          resolveFirstSave = resolve
        })
        return { deletedElsewhereIds: [] }
      })
      .mockResolvedValueOnce({ deletedElsewhereIds: [] })
    const { result } = renderHook(() => useSharedAiChatHistory())

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })
    act(() => {
      result.current.selectConversation('conversation-2')
    })
    await waitFor(() => {
      expect(mocked.saveConversationHistory).toHaveBeenCalledTimes(1)
    })
    act(() => {
      result.current.selectConversation('conversation-1')
    })
    expect(mocked.saveConversationHistory).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveFirstSave?.()
    })
    await waitFor(() => {
      expect(mocked.saveConversationHistory).toHaveBeenCalledTimes(2)
    })
  })

  it('ロード前の操作と空メッセージ更新は保存しない', () => {
    mocked.loadConversationHistory.mockReturnValue(new Promise(() => undefined))
    const { result } = renderHook(() => useSharedAiChatHistory())

    act(() => {
      result.current.selectConversation('conversation-1')
      result.current.deleteConversation('conversation-1')
      result.current.updateMessages([])
      result.current.createConversation()
      result.current.updateMessages([
        {
          content: '   ',
          id: 'message-blank',
          role: 'user',
        },
      ])
    })

    expect(mocked.saveConversationHistory).not.toHaveBeenCalled()
  })

  it('会話を削除すると履歴から外し、アクティブ会話も切り替える', async () => {
    const { result } = renderHook(() => useSharedAiChatHistory())

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    act(() => {
      result.current.selectConversation('conversation-2')
    })
    await waitFor(() => {
      expect(result.current.activeConversation?.id).toBe('conversation-2')
    })

    act(() => {
      result.current.deleteConversation('conversation-2')
    })

    await waitFor(() => {
      expect(mocked.saveConversationHistory).toHaveBeenLastCalledWith({
        activeConversationId: 'conversation-1',
        delete: ['conversation-2'],
      })
    })

    await waitFor(() => {
      expect(result.current.historyItems.map((item) => item.id)).toStrictEqual([
        'conversation-1',
      ])
      expect(result.current.activeConversation?.id).toBe('conversation-1')
    })
  })

  it('存在しない会話削除は履歴を保存し直さない', async () => {
    const { result } = renderHook(() => useSharedAiChatHistory())

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    act(() => {
      result.current.deleteConversation('missing')
    })

    expect(mocked.saveConversationHistory).not.toHaveBeenCalled()
    expect(result.current.historyItems).toHaveLength(2)
  })

  it('pending 会話中に別の会話を削除しても pending をアクティブに保つ', async () => {
    const { result } = renderHook(() => useSharedAiChatHistory())

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    act(() => {
      result.current.createConversation()
    })
    await waitFor(() => {
      expect(result.current.activeConversation?.id).toBe('new-conversation')
    })

    act(() => {
      result.current.deleteConversation('conversation-2')
    })

    await waitFor(() => {
      expect(mocked.saveConversationHistory).toHaveBeenLastCalledWith({
        activeConversationId: 'new-conversation',
        delete: ['conversation-2'],
      })
    })
    expect(result.current.historyItems.map((item) => item.id)).toStrictEqual([
      'conversation-1',
    ])
  })

  it('pending ID の既存会話がある場合は重複追加せず置き換える', async () => {
    mocked.loadConversationHistory.mockResolvedValue({
      activeConversationId: 'new-conversation',
      conversations: [
        {
          createdAt: 1,
          id: 'new-conversation',
          messages: [],
          title: '新しい会話',
          updatedAt: 1,
        },
      ],
    })

    const { result } = renderHook(() => useSharedAiChatHistory())

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    act(() => {
      result.current.createConversation()
      result.current.updateMessages([
        {
          content: '既存の pending 会話を更新',
          id: 'message-1',
          role: 'user',
        },
      ])
    })

    await waitFor(() => {
      expect(mocked.saveConversationHistory).toHaveBeenCalledWith({
        activeConversationId: 'new-conversation',
        put: [
          {
            conversation: expect.objectContaining({
              id: 'new-conversation',
              messages: [
                {
                  content: '既存の pending 会話を更新',
                  id: 'message-1',
                  role: 'user',
                },
              ],
              title: '既存の pending 会話を更新',
            }),
            lastKnown: expect.objectContaining({
              id: 'new-conversation',
              messages: [],
            }),
          },
        ],
      })
    })
    expect(result.current.historyItems).toHaveLength(1)
  })

  it('最後の会話を削除すると履歴を空にして新しい会話へ戻す', async () => {
    mocked.loadConversationHistory.mockResolvedValue({
      activeConversationId: 'conversation-1',
      conversations: [
        {
          createdAt: 1,
          id: 'conversation-1',
          messages: [
            {
              content: '最初の会話',
              id: 'message-1',
              role: 'user',
            },
          ],
          title: '最初の会話',
          updatedAt: 1,
        },
      ],
    })

    const { result } = renderHook(() => useSharedAiChatHistory())

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    act(() => {
      result.current.deleteConversation('conversation-1')
    })

    await waitFor(() => {
      expect(mocked.saveConversationHistory).toHaveBeenLastCalledWith({
        activeConversationId: 'new-conversation',
        delete: ['conversation-1'],
      })
    })

    await waitFor(() => {
      expect(result.current.historyItems).toStrictEqual([])
      expect(result.current.activeConversation?.id).toBe('new-conversation')
      expect(result.current.activeConversation?.title).toBe('新しい会話')
    })
  })

  it('保存に失敗した会話は、次の保存に含めて失わない', async () => {
    mocked.saveConversationHistory.mockRejectedValueOnce(
      new Error('unavailable'),
    )
    const { result } = renderHook(() => useSharedAiChatHistory())
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    act(() => {
      result.current.updateMessages([
        { content: '失敗する質問', id: 'message-3', role: 'user' },
      ])
    })
    await waitFor(() => expect(result.current.historyError).toBe('save'))

    act(() => {
      result.current.selectConversation('conversation-2')
    })

    await waitFor(() => expect(result.current.historyError).toBeNull())
    expect(mocked.saveConversationHistory).toHaveBeenLastCalledWith({
      activeConversationId: 'conversation-2',
      put: [
        {
          conversation: expect.objectContaining({ title: '失敗する質問' }),
          lastKnown: expect.objectContaining({ title: '最初の会話' }),
        },
      ],
    })
  })

  describe('削除の保存に失敗したとき', () => {
    const deleteWithFailedSave = async (conversationId: string) => {
      mocked.saveConversationHistory.mockRejectedValueOnce(
        new Error('unavailable'),
      )
      const hook = renderHook(() => useSharedAiChatHistory())
      await waitFor(() => expect(hook.result.current.isLoading).toBe(false))
      act(() => hook.result.current.deleteConversation(conversationId))
      await waitFor(() => expect(hook.result.current.historyError).toBe('save'))
      return hook
    }

    it('次の保存で削除をやり直し、成功したら繰り返さない', async () => {
      const { result } = await deleteWithFailedSave('conversation-2')

      act(() => result.current.selectConversation('conversation-1'))
      await waitFor(() => expect(result.current.historyError).toBeNull())
      expect(mocked.saveConversationHistory).toHaveBeenLastCalledWith({
        activeConversationId: 'conversation-1',
        delete: ['conversation-2'],
      })

      act(() => result.current.selectConversation('conversation-1'))
      await waitFor(() =>
        expect(mocked.saveConversationHistory).toHaveBeenCalledTimes(3),
      )
      expect(mocked.saveConversationHistory).toHaveBeenLastCalledWith({
        activeConversationId: 'conversation-1',
      })
    })

    it('再同期で読み直しても、削除した会話を一覧へ戻さない', async () => {
      const { result } = await deleteWithFailedSave('conversation-2')
      const { conversations } = await mocked.loadConversationHistory()
      mocked.readStoredConversations.mockResolvedValueOnce(conversations)

      await act(async () => {
        mocked.subscribeConversationHistory.mock.calls[0]?.[0]()
      })

      expect(mocked.readStoredConversations).toHaveBeenCalledOnce()
      expect(result.current.historyItems.map(({ id }) => id)).toStrictEqual([
        'conversation-1',
      ])
    })

    it('表示言語の変更で読み込み直しても、残った会話を表示する', async () => {
      const { rerender, result } = await deleteWithFailedSave('conversation-1')

      mocked.interruptedResponse = '中断されました'
      rerender()

      await waitFor(() => expect(result.current.historyError).toBeNull())
      expect(mocked.loadConversationHistory).toHaveBeenCalledTimes(2)
      expect(result.current.historyItems).toMatchObject([
        { id: 'conversation-2', isActive: true },
      ])
    })
  })

  it('削除前に待っていた保存へ、削除する会話の内容を含めない', async () => {
    const { result } = renderHook(() => useSharedAiChatHistory())
    await waitFor(() => expect(result.current.isLoading).toBe(false))

    act(() => {
      result.current.updateMessages([
        { content: '削除直前の質問', id: 'message-3', role: 'user' },
      ])
      result.current.deleteConversation('conversation-1')
    })

    await waitFor(() =>
      expect(mocked.saveConversationHistory).toHaveBeenCalledTimes(2),
    )
    expect(mocked.saveConversationHistory).toHaveBeenNthCalledWith(1, {
      activeConversationId: 'conversation-1',
      delete: ['conversation-1'],
    })
    expect(mocked.saveConversationHistory).toHaveBeenNthCalledWith(2, {
      activeConversationId: 'conversation-2',
    })
  })

  it('保存と重なった再同期は、保存後の内容を読み直してから反映する', async () => {
    const { result } = renderHook(() => useSharedAiChatHistory())
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    const notify = mocked.subscribeConversationHistory.mock.calls[0]?.[0]
    const added = {
      createdAt: 3,
      id: 'conversation-3',
      messages: [],
      title: '追加',
      updatedAt: 3,
    }
    let resolveFirstRead: ((value: unknown) => void) | undefined
    mocked.readStoredConversations
      .mockImplementationOnce(
        async () =>
          new Promise((resolve) => {
            resolveFirstRead = resolve
          }),
      )
      .mockResolvedValueOnce([added])

    act(() => {
      notify()
      notify()
    })
    await waitFor(() => expect(resolveFirstRead).toBeDefined())
    act(() => {
      result.current.selectConversation('conversation-2')
    })
    await act(async () => resolveFirstRead?.([]))

    await waitFor(() =>
      expect(result.current.historyItems.map(({ id }) => id)).toStrictEqual([
        'conversation-3',
      ]),
    )
    expect(mocked.readStoredConversations).toHaveBeenCalledTimes(2)
  })

  it('再同期の読み込みに失敗しても表示中の履歴を保つ', async () => {
    const { result } = renderHook(() => useSharedAiChatHistory())
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    mocked.readStoredConversations.mockRejectedValueOnce(
      new Error('unavailable'),
    )

    await act(async () => {
      mocked.subscribeConversationHistory.mock.calls[0]?.[0]()
    })

    expect(mocked.readStoredConversations).toHaveBeenCalledOnce()
    expect(result.current.historyItems).toHaveLength(2)
    expect(result.current.historyError).toBeNull()
  })
})
