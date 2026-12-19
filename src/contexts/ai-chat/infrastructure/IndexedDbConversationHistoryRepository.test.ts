import { describe, expect, it, vi } from 'vitest'

import type {
  PersistenceJsonRecord,
  PersistenceMessageRecord,
} from './IndexedDbConversationHistoryRepository'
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

describe('createIndexedDbAiConversationHistoryDataPlane.replace', () => {
  it('差分だけを commit し、選択を保存する', async () => {
    const { commit, plane, selection } = createPlane({
      conversations: [conversationRecord()],
      messages: [messageRecord()],
      revision: 5,
    })
    await plane.replace({
      activeConversationId: 'conv-1',
      conversations: [
        {
          createdAt: 10,
          id: 'conv-1',
          messages: [{ content: 'hello', id: 'msg-1', role: 'user' }],
          title: 'Chat',
          updatedAt: 100,
        },
        {
          createdAt: 20,
          id: 'conv-2',
          messages: [{ content: 'new', id: 'msg-2', role: 'assistant' }],
          title: 'Second',
          updatedAt: 200,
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

  it('削除対象を commit に含め、変更がなければ commit しない', async () => {
    const { commit, plane } = createPlane({
      conversations: [conversationRecord()],
      messages: [messageRecord()],
      revision: 2,
    })
    await plane.replace({ activeConversationId: undefined, conversations: [] })
    expect(commit).toHaveBeenCalledTimes(1)
    const [plan] = commit.mock.calls[0] as unknown as [
      { conversations: { delete?: string[] }; messages: { delete?: string[] } },
    ]
    expect(plan.conversations.delete).toEqual(['conv-1'])
    expect(plan.messages.delete).toEqual(['msg-1'])

    const unchanged = createPlane({
      conversations: [conversationRecord()],
      messages: [messageRecord()],
      revision: 2,
    })
    await unchanged.plane.replace({
      activeConversationId: 'conv-1',
      conversations: [
        {
          createdAt: 10,
          id: 'conv-1',
          messages: [{ content: 'hello', id: 'msg-1', role: 'user' }],
          title: 'Chat',
          updatedAt: 100,
        },
      ],
    })
    expect(unchanged.commit).not.toHaveBeenCalled()
  })

  it('重複 ID や不正な入力を拒否する', async () => {
    const { plane } = createPlane({
      conversations: [],
      messages: [],
      revision: 0,
    })
    const conversation = {
      createdAt: 10,
      id: 'conv-1',
      messages: [],
      title: 'Chat',
      updatedAt: 100,
    }
    await expect(
      plane.replace({
        activeConversationId: 'conv-1',
        conversations: [conversation, conversation],
      }),
    ).rejects.toThrow(TypeError)
    await expect(
      plane.replace({
        activeConversationId: 'conv-1',
        conversations: [{ ...conversation, createdAt: -5 }],
      }),
    ).rejects.toThrow(TypeError)
    await expect(
      plane.replace({
        activeConversationId: 'conv-1',
        conversations: [
          {
            ...conversation,
            messages: [
              { content: 'a', id: 'm', role: 'user' },
              { content: 'b', id: 'm', role: 'assistant' },
            ],
          },
        ],
      }),
    ).rejects.toThrow(TypeError)
    await expect(
      plane.replace({
        activeConversationId: 'conv-1',
        conversations: [
          {
            ...conversation,
            messages: [{ content: 'a', id: 'm', role: 'system' }],
          },
        ],
      }),
    ).rejects.toThrow(TypeError)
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
      plane.replace({
        activeConversationId: 'conv-1',
        conversations: [
          {
            createdAt: 10,
            id: 'conv-1',
            messages: [cyclic],
            title: 'Chat',
            updatedAt: 100,
          },
        ],
      }),
    ).rejects.toThrow(TypeError)
  })
})
