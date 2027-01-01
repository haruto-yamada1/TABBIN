import { describe, expect, it, vi } from 'vitest'

import type {
  PersistenceJsonRecord,
  PersistenceMessageRecord,
} from '@/contexts/ai-chat/domain/storedConversation'

import { createIndexedDbAiConversationHistoryDataPlane } from './IndexedDbConversationHistoryRepository'

type Snapshot = {
  conversations: PersistenceJsonRecord[]
  messages: PersistenceMessageRecord[]
  revision: number
}

const conversationRecord = (
  overrides: Partial<PersistenceJsonRecord> = {},
): PersistenceJsonRecord => ({
  id: 'conv-1',
  updatedAt: 100,
  value: { createdAt: 10, messageIds: ['msg-1'], title: 'Chat' },
  ...overrides,
})

const messageRecord = (
  overrides: Partial<PersistenceMessageRecord> = {},
): PersistenceMessageRecord => ({
  conversationId: 'conv-1',
  createdAt: 11,
  id: 'msg-1',
  value: { content: 'hello', id: 'msg-1', role: 'user' },
  ...overrides,
})

const createPlane = (snapshot: Snapshot) => {
  const selection = new Map<string, unknown>()
  const commit = vi.fn(async () => undefined)
  const plane = createIndexedDbAiConversationHistoryDataPlane({
    isRevisionConflict: () => false,
    reader: { readConsistentSnapshot: async () => snapshot },
    selectionStorage: {
      get: async (keys: string | readonly string[]) => {
        const key = typeof keys === 'string' ? keys : keys[0]
        return key === undefined ? {} : { [key]: selection.get(key) }
      },
      set: async (values: Record<string, unknown>) => {
        for (const [key, value] of Object.entries(values)) {
          selection.set(key, value)
        }
      },
    },
    unitOfWork: { commit },
  })
  return { commit, plane, selection }
}

describe('createIndexedDbAiConversationHistoryDataPlane.read', () => {
  it('messageIds の順序で会話を復元し、選択中の会話を返す', async () => {
    const { plane, selection } = createPlane({
      conversations: [conversationRecord()],
      messages: [messageRecord()],
      revision: 3,
    })
    selection.set('activeAiChatConversationId', 'conv-1')
    const result = await plane.read()
    expect(result.activeConversationId).toBe('conv-1')
    expect(result.conversations).toEqual([
      {
        createdAt: 10,
        id: 'conv-1',
        messages: [{ content: 'hello', id: 'msg-1', role: 'user' }],
        title: 'Chat',
        updatedAt: 100,
      },
    ])
  })

  it('messageIds の明示順が格納順・作成時刻順より優先される', async () => {
    const { plane } = createPlane({
      conversations: [
        conversationRecord({
          value: {
            createdAt: 10,
            messageIds: ['msg-2', 'msg-1'],
            title: 'Chat',
          },
        }),
      ],
      messages: [
        messageRecord(),
        messageRecord({
          createdAt: 12,
          id: 'msg-2',
          value: { content: 'second', id: 'msg-2', role: 'assistant' },
        }),
      ],
      revision: 1,
    })
    const result = await plane.read()
    const [conversation] = result.conversations as {
      messages: { id: string }[]
    }[]
    expect(conversation?.messages.map((m) => m.id)).toEqual(['msg-2', 'msg-1'])
  })

  it('messageIds がない会話は作成時刻順に並べる', async () => {
    const { plane } = createPlane({
      conversations: [
        conversationRecord({
          value: { createdAt: 10, title: 'Chat' },
        }),
      ],
      messages: [
        messageRecord({
          createdAt: 30,
          id: 'msg-2',
          value: { content: 'later', id: 'msg-2', role: 'assistant' },
        }),
        messageRecord(),
      ],
      revision: 1,
    })
    const result = await plane.read()
    const [conversation] = result.conversations as {
      messages: { id: string }[]
    }[]
    expect(conversation?.messages.map((m) => m.id)).toEqual(['msg-1', 'msg-2'])
  })

  it('不正な会話レコードを拒否する', async () => {
    const { plane } = createPlane({
      conversations: [
        conversationRecord({ value: { createdAt: -1, title: 'Chat' } }),
      ],
      messages: [],
      revision: 1,
    })
    await expect(plane.read()).rejects.toThrow(TypeError)
  })

  it('messageIds の重複や件数不一致を拒否する', async () => {
    const duplicated = createPlane({
      conversations: [
        conversationRecord({
          value: {
            createdAt: 10,
            messageIds: ['msg-1', 'msg-1'],
            title: 'Chat',
          },
        }),
      ],
      messages: [messageRecord()],
      revision: 1,
    })
    await expect(duplicated.plane.read()).rejects.toThrow(TypeError)
    const mismatched = createPlane({
      conversations: [conversationRecord()],
      messages: [],
      revision: 1,
    })
    await expect(mismatched.plane.read()).rejects.toThrow(TypeError)
  })

  it('不正なメッセージや ID 不一致を拒否する', async () => {
    const { plane } = createPlane({
      conversations: [
        conversationRecord({ value: { createdAt: 10, title: 'Chat' } }),
      ],
      messages: [
        messageRecord({
          value: { content: 'x', id: 'other', role: 'user' },
        }),
      ],
      revision: 1,
    })
    await expect(plane.read()).rejects.toThrow(TypeError)
  })
})

const storedConversation = {
  createdAt: 10,
  id: 'conv-1',
  messages: [{ content: 'hello', id: 'msg-1', role: 'user' }],
  title: 'Chat',
  updatedAt: 100,
}

describe('createIndexedDbAiConversationHistoryDataPlane.change', () => {
  it('渡した会話の差分だけを commit し、選択を保存する', async () => {
    const { commit, plane, selection } = createPlane({
      conversations: [conversationRecord()],
      messages: [messageRecord()],
      revision: 5,
    })
    await plane.change({
      activeConversationId: 'conv-1',
      put: [
        { conversation: storedConversation, lastKnown: storedConversation },
        {
          conversation: {
            createdAt: 20,
            id: 'conv-2',
            messages: [{ content: 'new', id: 'msg-2', role: 'assistant' }],
            title: 'Second',
            updatedAt: 200,
          },
        },
      ],
    })
    expect(commit).toHaveBeenCalledTimes(1)
    const [plan, options] = commit.mock.calls[0] as unknown as [
      {
        conversations: { put?: { id: string }[] }
        messages: { put?: { id: string }[] }
      },
      { expectedRevision: number },
    ]
    expect(options.expectedRevision).toBe(5)
    expect(plan.conversations.put?.map((r) => r.id)).toEqual(['conv-2'])
    expect(plan.messages.put?.map((r) => r.id)).toEqual(['msg-2'])
    expect(selection.get('activeAiChatConversationId')).toBe('conv-1')
  })

  it('明示された会話だけを、画面が知らないメッセージも含めて削除する', async () => {
    const snapshot = {
      conversations: [
        conversationRecord({
          value: {
            createdAt: 10,
            messageIds: ['msg-1', 'msg-2'],
            title: 'Chat',
          },
        }),
        conversationRecord({
          id: 'conv-2',
          value: { createdAt: 10, messageIds: ['msg-3'], title: 'Other' },
        }),
      ],
      messages: [
        messageRecord(),
        messageRecord({
          id: 'msg-2',
          value: { content: 'x', id: 'msg-2', role: 'user' },
        }),
        messageRecord({
          conversationId: 'conv-2',
          id: 'msg-3',
          value: { content: 'x', id: 'msg-3', role: 'user' },
        }),
      ],
      revision: 2,
    }
    const { commit, plane } = createPlane(snapshot)
    await plane.change({ activeConversationId: 'conv-2', delete: ['conv-1'] })
    expect(commit).toHaveBeenCalledExactlyOnceWith(
      {
        conversations: { delete: ['conv-1'] },
        messages: { delete: ['msg-1', 'msg-2'] },
      },
      { expectedRevision: 2 },
    )
  })

  it('変更がない場合や削除済みの会話の削除では commit しない', async () => {
    const { commit, plane } = createPlane({
      conversations: [conversationRecord()],
      messages: [messageRecord()],
      revision: 2,
    })
    await plane.change({ activeConversationId: 'conv-1' })
    await plane.change({
      activeConversationId: 'conv-1',
      delete: ['already-deleted'],
      put: [
        { conversation: storedConversation, lastKnown: storedConversation },
      ],
    })
    expect(commit).not.toHaveBeenCalled()
  })

  it('他の画面で削除された会話は書き込まず、選択も変えずに知らせる', async () => {
    const { commit, plane, selection } = createPlane({
      conversations: [],
      messages: [],
      revision: 2,
    })
    selection.set('activeAiChatConversationId', 'conv-2')
    await expect(
      plane.change({
        activeConversationId: 'conv-1',
        put: [
          {
            conversation: { ...storedConversation, updatedAt: 200 },
            lastKnown: storedConversation,
          },
        ],
      }),
    ).resolves.toEqual({ deletedElsewhereIds: ['conv-1'] })
    expect(commit).not.toHaveBeenCalled()
    expect(selection.get('activeAiChatConversationId')).toBe('conv-2')
  })

  it('保存の直前に他の画面が保存したら、最新の内容へ反映し直す', async () => {
    const snapshots = [
      {
        conversations: [conversationRecord()],
        messages: [messageRecord()],
        revision: 1,
      },
      { conversations: [], messages: [], revision: 2 },
    ]
    const conflict = new Error('conflict')
    const commit = vi.fn().mockRejectedValueOnce(conflict)
    const plane = createIndexedDbAiConversationHistoryDataPlane({
      isRevisionConflict: (error) => error === conflict,
      reader: {
        readConsistentSnapshot: async () => {
          const next = snapshots.shift()
          if (!next) {
            throw new Error('unexpected read')
          }
          return next
        },
      },
      selectionStorage: { get: async () => ({}), set: async () => {} },
      unitOfWork: { commit },
    })
    await expect(
      plane.change({
        activeConversationId: 'conv-1',
        put: [
          {
            conversation: { ...storedConversation, updatedAt: 200 },
            lastKnown: storedConversation,
          },
        ],
      }),
    ).resolves.toEqual({ deletedElsewhereIds: ['conv-1'] })
    expect(commit).toHaveBeenCalledTimes(1)
  })

  it('競合が続く場合と競合以外の失敗は呼び出し元へ返す', async () => {
    const conflict = new Error('conflict')
    const createFailingPlane = (error: Error) => {
      const commit = vi.fn().mockRejectedValue(error)
      const plane = createIndexedDbAiConversationHistoryDataPlane({
        isRevisionConflict: (reason) => reason === conflict,
        reader: {
          readConsistentSnapshot: async () => ({
            conversations: [],
            messages: [],
            revision: 1,
          }),
        },
        selectionStorage: { get: async () => ({}), set: async () => {} },
        unitOfWork: { commit },
      })
      return { commit, plane }
    }
    const change = {
      activeConversationId: 'conv-1',
      put: [{ conversation: storedConversation }],
    }
    const conflicting = createFailingPlane(conflict)
    await expect(conflicting.plane.change(change)).rejects.toBe(conflict)
    expect(conflicting.commit).toHaveBeenCalledTimes(5)

    const unavailable = new Error('unavailable')
    const failing = createFailingPlane(unavailable)
    await expect(failing.plane.change(change)).rejects.toBe(unavailable)
    expect(failing.commit).toHaveBeenCalledTimes(1)
  })

  it('重複 ID や不正な入力を拒否する', async () => {
    const { commit, plane } = createPlane({
      conversations: [conversationRecord()],
      messages: [messageRecord()],
      revision: 0,
    })
    const conversation = {
      createdAt: 10,
      id: 'conv-2',
      messages: [] as unknown[],
      title: 'Chat',
      updatedAt: 100,
    }
    const invalidConversations = [
      [conversation, conversation],
      [{ ...conversation, createdAt: -5 }],
      [
        {
          ...conversation,
          messages: [
            { content: 'a', id: 'm', role: 'user' },
            { content: 'b', id: 'm', role: 'assistant' },
          ],
        },
      ],
      [
        {
          ...conversation,
          messages: [{ content: 'a', id: 'm', role: 'system' }],
        },
      ],
      // 別の会話が保存済みのメッセージ ID
      [
        {
          ...conversation,
          messages: [{ content: 'a', id: 'msg-1', role: 'user' }],
        },
      ],
      // 同時に保存する別の会話と同じメッセージ ID
      ['conv-2', 'conv-3'].map((id) => ({
        ...conversation,
        id,
        messages: [{ content: 'a', id: 'm', role: 'user' }],
      })),
    ]
    await Promise.all(
      invalidConversations.map(async (conversations) =>
        expect(
          plane.change({
            activeConversationId: 'conv-2',
            put: conversations.map((value) => ({ conversation: value })),
          }),
        ).rejects.toThrow(TypeError),
      ),
    )
    expect(commit).not.toHaveBeenCalled()
  })

  it('JSON 化できないメッセージを拒否する', async () => {
    const { plane } = createPlane({
      conversations: [],
      messages: [],
      revision: 0,
    })
    const cyclic: Record<string, unknown> = {
      content: 'a',
      id: 'm',
      role: 'user',
    }
    cyclic.self = cyclic
    await expect(
      plane.change({
        activeConversationId: 'conv-1',
        put: [{ conversation: { ...storedConversation, messages: [cyclic] } }],
      }),
    ).rejects.toThrow(TypeError)
  })
})
