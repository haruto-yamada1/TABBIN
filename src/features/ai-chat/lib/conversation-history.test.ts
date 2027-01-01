import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocked = vi.hoisted(() => ({ change: vi.fn(), read: vi.fn() }))

vi.mock('@/app/composition/aiConversationHistoryDataPlane', () => ({
  getAiConversationHistoryDataPlane: () => ({
    change: mocked.change,
    read: mocked.read,
  }),
}))

import {
  buildConversationTitle,
  createConversationRecord,
  loadConversationHistory,
  saveConversationHistory,
  toPlainTextPreview,
} from './conversation-history'

describe('conversation-history', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.read.mockResolvedValue({
      activeConversationId: undefined,
      conversations: [],
    })
    // 保存した会話は、次の読み取りで返る。
    mocked.change.mockImplementation(async ({ activeConversationId, put }) => {
      const conversations = (put ?? []).map(
        ({ conversation }: { conversation: unknown }) => conversation,
      )
      mocked.read.mockResolvedValue({ activeConversationId, conversations })
      return { deletedElsewhereIds: [] }
    })
  })

  it('最初の user メッセージから会話タイトルを生成する', () => {
    expect(
      buildConversationTitle([
        {
          content: '  毎朝読むべき保存タブを要約して  ',
          id: 'message-1',
          role: 'user',
        },
      ]),
    ).toBe('毎朝読むべき保存タブを要約して')

    expect(
      buildConversationTitle([
        {
          content: '',
          id: 'message-1',
          role: 'assistant',
        },
      ]),
    ).toBe('新しい会話')
  })

  it('会話プレビューから Markdown 記法と改行を取り除く', () => {
    expect(
      toPlainTextPreview(
        '# 見出し\n\n- **重要**なタブを[まとめる](https://example.com)\n```ts\nconst x = 1\n```\n> 引用',
      ),
    ).toBe('見出し 重要なタブをまとめる const x = 1 引用')
    expect(toPlainTextPreview('   \n\t  ')).toBe('')
  })

  it('会話プレビューの表は罫線を除き、文中の縦棒は残す', () => {
    expect(
      toPlainTextPreview(
        '集計：\n\n| 分類 | 件数 |\n|:---|---:|\n| 記事 | 3 |\n| 動画 | 5 |',
      ),
    ).toBe('集計： 分類 件数 記事 3 動画 5')
    expect(toPlainTextPreview('a | b を選ぶ')).toBe('a | b を選ぶ')
  })

  it('履歴が空なら新しい会話を 1 件返す', async () => {
    const history = await loadConversationHistory()

    expect(history.activeConversationId).toBe(history.conversations[0]?.id)
    expect(history.conversations).toHaveLength(1)
    expect(history.conversations[0]?.title).toBe('新しい会話')
  })

  it('読み込み時に中断された assistant メッセージを正規化して保存し直す', async () => {
    mocked.read.mockResolvedValue({
      activeConversationId: 'conversation-1',
      conversations: [
        {
          createdAt: 1,
          id: 'conversation-1',
          messages: [
            {
              content: '質問です',
              id: 'message-1',
              role: 'user',
            },
            {
              content: '',
              id: 'message-2',
              isStreaming: true,
              reasoning: 'checking tabs',
              role: 'assistant',
            },
          ],
          title: '質問です',
          updatedAt: 1,
        },
      ],
    })

    const history = await loadConversationHistory()

    expect(history).toStrictEqual({
      activeConversationId: 'conversation-1',
      conversations: [
        {
          createdAt: 1,
          id: 'conversation-1',
          messages: [
            {
              content: '質問です',
              id: 'message-1',
              role: 'user',
            },
            {
              content:
                'The previous response was interrupted. Send your message again if needed.',
              id: 'message-2',
              isStreaming: false,
              reasoning: 'checking tabs',
              role: 'assistant',
            },
          ],
          title: '質問です',
          updatedAt: 1,
        },
      ],
    })

    expect(mocked.change).toHaveBeenCalledWith({
      activeConversationId: 'conversation-1',
      put: [
        {
          conflictWinner: 'stored',
          conversation: history.conversations[0],
          lastKnown: expect.objectContaining({
            id: 'conversation-1',
            messages: [
              expect.objectContaining({ id: 'message-1' }),
              expect.objectContaining({ id: 'message-2', isStreaming: true }),
            ],
          }),
        },
      ],
    })
  })

  it('本文がある中断 assistant メッセージは本文を残して中断文言を追記する', async () => {
    mocked.read.mockResolvedValue({
      activeConversationId: 'conversation-1',
      conversations: [
        {
          createdAt: 1,
          id: 'conversation-1',
          messages: [
            {
              content: '途中までの回答',
              id: 'message-2',
              isStreaming: true,
              role: 'assistant',
            },
          ],
          title: '会話',
          updatedAt: 1,
        },
      ],
    })

    const history = await loadConversationHistory()

    expect(history.conversations[0]?.messages[0]).toStrictEqual({
      content:
        '途中までの回答\n\nThe previous response was interrupted. Send your message again if needed.',
      id: 'message-2',
      isStreaming: false,
      role: 'assistant',
    })
    expect(mocked.change).toHaveBeenCalledTimes(1)
  })

  it('中断文言が既に含まれる assistant メッセージは追記しない', async () => {
    mocked.read.mockResolvedValue({
      activeConversationId: 'conversation-1',
      conversations: [
        {
          createdAt: 1,
          id: 'conversation-1',
          messages: [
            {
              content:
                '途中までの回答\n\nThe previous response was interrupted. Send your message again if needed.',
              id: 'message-2',
              isStreaming: true,
              role: 'assistant',
            },
          ],
          title: '会話',
          updatedAt: 1,
        },
      ],
    })

    const history = await loadConversationHistory()

    expect(history.conversations[0]?.messages[0]).toStrictEqual({
      content:
        '途中までの回答\n\nThe previous response was interrupted. Send your message again if needed.',
      id: 'message-2',
      isStreaming: false,
      role: 'assistant',
    })
  })

  it('通常の履歴は読み込み時に保存し直さない', async () => {
    mocked.read.mockResolvedValue({
      activeConversationId: 'conversation-1',
      conversations: [
        {
          createdAt: 1,
          id: 'conversation-1',
          messages: [
            {
              content: '完了済みの回答',
              id: 'message-1',
              isStreaming: false,
              role: 'assistant',
            },
          ],
          title: '会話',
          updatedAt: 1,
        },
      ],
    })

    await loadConversationHistory()

    expect(mocked.change).not.toHaveBeenCalled()
  })

  it('active id が存在しない場合は先頭会話を active にする', async () => {
    mocked.read.mockResolvedValue({
      activeConversationId: 'missing-conversation',
      conversations: [
        {
          createdAt: 1,
          id: 'conversation-1',
          messages: [],
          title: '会話',
          updatedAt: 1,
        },
      ],
    })

    const history = await loadConversationHistory()

    expect(history.activeConversationId).toBe('conversation-1')
  })

  it('履歴をdomain data planeに保存する', async () => {
    const conversation = createConversationRecord({
      id: 'conversation-1',
      messages: [
        {
          content: 'いま重要なタブを抽出して',
          id: 'message-1',
          role: 'user',
        },
      ],
    })

    await saveConversationHistory({
      activeConversationId: conversation.id,
      put: [{ conversation }],
    })

    expect(mocked.change).toHaveBeenCalledWith({
      activeConversationId: 'conversation-1',
      put: [{ conversation }],
    })
  })

  it('IndexedDB failureを空の履歴や保存成功に置き換えず呼び出し元へ返す', async () => {
    const error = new Error('database unavailable')
    mocked.read.mockRejectedValueOnce(error)
    await expect(loadConversationHistory()).rejects.toBe(error)
    mocked.change.mockRejectedValueOnce(error)
    await expect(
      saveConversationHistory({
        activeConversationId: 'conversation-1',
        delete: ['conversation-2'],
      }),
    ).rejects.toBe(error)
  })
})
