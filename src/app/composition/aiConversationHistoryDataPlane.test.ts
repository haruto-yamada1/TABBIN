import { describe, expect, it, vi } from 'vitest'

import type { PersistenceLogicalSnapshot } from '@/contexts/saved-tabs/application/ports/PersistenceV2SnapshotReaderPort'

import { createIndexedDbAiConversationHistoryDataPlane } from './aiConversationHistoryDataPlane'

const emptySavedTabs = {
  categories: [],
  collections: [],
  groups: [],
  memberships: [],
  urls: [],
}

const createSnapshot = (): PersistenceLogicalSnapshot => ({
  analyticsViews: [],
  conversations: [
    {
      id: 'conversation-1',
      updatedAt: 20,
      value: {
        createdAt: 10,
        messageIds: ['message-1'],
        title: 'Existing',
      },
    },
  ],
  messages: [
    {
      conversationId: 'conversation-1',
      createdAt: 10,
      id: 'message-1',
      value: { content: 'Hello', id: 'message-1', role: 'user' },
    },
  ],
  revision: 7,
  savedTabs: emptySavedTabs,
})

describe('aiConversationHistoryDataPlane', () => {
  it('IndexedDB recordsとChrome selectionから会話を復元する', async () => {
    const dataPlane = createIndexedDbAiConversationHistoryDataPlane({
      isRevisionConflict: () => false,
      reader: { readConsistentSnapshot: async () => createSnapshot() },
      selectionStorage: {
        get: async () => ({ activeAiChatConversationId: 'conversation-1' }),
        set: async () => {},
      },
      unitOfWork: { commit: vi.fn() },
    })

    await expect(dataPlane.read()).resolves.toEqual({
      activeConversationId: 'conversation-1',
      conversations: [
        {
          createdAt: 10,
          id: 'conversation-1',
          messages: [{ content: 'Hello', id: 'message-1', role: 'user' }],
          title: 'Existing',
          updatedAt: 20,
        },
      ],
    })
  })

  it('conversationに記録したmessage ID順で履歴を復元する', async () => {
    const snapshot: PersistenceLogicalSnapshot = {
      ...createSnapshot(),
      conversations: [
        {
          id: 'conversation-1',
          updatedAt: 20,
          value: {
            createdAt: 10,
            messageIds: ['message-z', 'message-a'],
            title: 'Existing',
          },
        },
      ],
      messages: [
        {
          conversationId: 'conversation-1',
          createdAt: 10,
          id: 'message-a',
          value: { content: 'Second', id: 'message-a', role: 'assistant' },
        },
        {
          conversationId: 'conversation-1',
          createdAt: 10,
          id: 'message-z',
          value: { content: 'First', id: 'message-z', role: 'user' },
        },
      ],
    }
    const dataPlane = createIndexedDbAiConversationHistoryDataPlane({
      isRevisionConflict: () => false,
      reader: { readConsistentSnapshot: async () => snapshot },
      selectionStorage: {
        get: async () => ({ activeAiChatConversationId: 'conversation-1' }),
        set: async () => {},
      },
      unitOfWork: { commit: vi.fn() },
    })

    const history = await dataPlane.read()

    expect(history.conversations).toEqual([
      expect.objectContaining({
        messages: [
          expect.objectContaining({ id: 'message-z' }),
          expect.objectContaining({ id: 'message-a' }),
        ],
      }),
    ])
  })

  it('message order markerとrecord集合が一致しなければfail closedにする', async () => {
    const snapshot: PersistenceLogicalSnapshot = {
      ...createSnapshot(),
      conversations: [
        {
          id: 'conversation-1',
          updatedAt: 20,
          value: {
            createdAt: 10,
            messageIds: ['missing-message'],
            title: 'Existing',
          },
        },
      ],
    }
    const dataPlane = createIndexedDbAiConversationHistoryDataPlane({
      isRevisionConflict: () => false,
      reader: { readConsistentSnapshot: async () => snapshot },
      selectionStorage: {
        get: async () => ({ activeAiChatConversationId: 'conversation-1' }),
        set: async () => {},
      },
      unitOfWork: { commit: vi.fn() },
    })

    await expect(dataPlane.read()).rejects.toThrow(
      'AI conversation message order is invalid.',
    )
  })

  it('旧Persistence v2のmarkerless recordはtimestampとIDで安定して復元する', async () => {
    const snapshot: PersistenceLogicalSnapshot = {
      ...createSnapshot(),
      conversations: [
        {
          id: 'conversation-1',
          updatedAt: 20,
          value: { createdAt: 10, title: 'Existing' },
        },
      ],
      messages: [
        {
          conversationId: 'conversation-1',
          createdAt: 10,
          id: 'message-z',
          value: { content: 'Second', id: 'message-z', role: 'assistant' },
        },
        {
          conversationId: 'conversation-1',
          createdAt: 10,
          id: 'message-a',
          value: { content: 'First', id: 'message-a', role: 'user' },
        },
      ],
    }
    const dataPlane = createIndexedDbAiConversationHistoryDataPlane({
      isRevisionConflict: () => false,
      reader: { readConsistentSnapshot: async () => snapshot },
      selectionStorage: {
        get: async () => ({ activeAiChatConversationId: 'conversation-1' }),
        set: async () => {},
      },
      unitOfWork: { commit: vi.fn() },
    })

    const history = await dataPlane.read()

    expect(history.conversations).toEqual([
      expect.objectContaining({
        messages: [
          expect.objectContaining({ id: 'message-a' }),
          expect.objectContaining({ id: 'message-z' }),
        ],
      }),
    ])
  })

  it('IndexedDB会話とmessageの追加・削除を一つのrevision guarded commitで保存する', async () => {
    const commit = vi.fn(async () => ({
      changedScopes: ['conversations'] as const,
      revision: 8,
    }))
    const selectionStorage = {
      get: vi.fn(async () => ({})),
      set: vi.fn(async () => {}),
    }
    const dataPlane = createIndexedDbAiConversationHistoryDataPlane({
      isRevisionConflict: () => false,
      reader: { readConsistentSnapshot: async () => createSnapshot() },
      selectionStorage,
      unitOfWork: { commit },
    })

    await dataPlane.change({
      activeConversationId: 'conversation-2',
      delete: ['conversation-1'],
      put: [
        {
          conversation: {
            createdAt: 30,
            id: 'conversation-2',
            messages: [
              { content: 'First', id: 'message-2', role: 'user' },
              { content: 'Second', id: 'message-3', role: 'assistant' },
            ],
            title: 'Next',
            updatedAt: 40,
          },
        },
      ],
    })

    expect(commit).toHaveBeenCalledWith(
      {
        conversations: {
          delete: ['conversation-1'],
          put: [
            {
              id: 'conversation-2',
              updatedAt: 40,
              value: {
                createdAt: 30,
                messageIds: ['message-2', 'message-3'],
                title: 'Next',
              },
            },
          ],
        },
        messages: {
          delete: ['message-1'],
          put: [
            {
              conversationId: 'conversation-2',
              createdAt: 30,
              id: 'message-2',
              value: { content: 'First', id: 'message-2', role: 'user' },
            },
            {
              conversationId: 'conversation-2',
              createdAt: 30,
              id: 'message-3',
              value: {
                content: 'Second',
                id: 'message-3',
                role: 'assistant',
              },
            },
          ],
        },
      },
      { expectedRevision: 7 },
    )
    expect(selectionStorage.set).toHaveBeenCalledWith({
      activeAiChatConversationId: 'conversation-2',
    })
  })

  it('保存済みと同じ内容ではselectionだけを保存する', async () => {
    const commit = vi.fn()
    const selectionStorage = {
      get: vi.fn(async () => ({})),
      set: vi.fn(async () => {}),
    }
    const dataPlane = createIndexedDbAiConversationHistoryDataPlane({
      isRevisionConflict: () => false,
      reader: { readConsistentSnapshot: async () => createSnapshot() },
      selectionStorage,
      unitOfWork: { commit },
    })

    await dataPlane.change({
      activeConversationId: 'conversation-1',
      put: [
        {
          conversation: {
            createdAt: 10,
            id: 'conversation-1',
            messages: [{ content: 'Hello', id: 'message-1', role: 'user' }],
            title: 'Existing',
            updatedAt: 20,
          },
        },
      ],
    })

    expect(commit).not.toHaveBeenCalled()
    expect(selectionStorage.set).toHaveBeenCalledWith({
      activeAiChatConversationId: 'conversation-1',
    })
  })

  it('会話の日時変更で既存messageのprovenanceを再同期しない', async () => {
    const commit = vi.fn(async () => ({
      changedScopes: ['conversations'] as const,
      revision: 8,
    }))
    const dataPlane = createIndexedDbAiConversationHistoryDataPlane({
      isRevisionConflict: () => false,
      reader: { readConsistentSnapshot: async () => createSnapshot() },
      selectionStorage: {
        get: vi.fn(async () => ({})),
        set: vi.fn(async () => {}),
      },
      unitOfWork: { commit },
    })

    await dataPlane.change({
      activeConversationId: 'conversation-1',
      put: [
        {
          conversation: {
            createdAt: 30,
            id: 'conversation-1',
            messages: [{ content: 'Hello', id: 'message-1', role: 'user' }],
            title: 'Existing',
            updatedAt: 40,
          },
        },
      ],
    })

    expect(commit).toHaveBeenCalledWith(
      {
        conversations: {
          put: [
            {
              id: 'conversation-1',
              updatedAt: 40,
              value: {
                createdAt: 30,
                messageIds: ['message-1'],
                title: 'Existing',
              },
            },
          ],
        },
        messages: {},
      },
      { expectedRevision: 7 },
    )
  })

  it('Chrome Storageと同様にmessageのoptional undefined fieldを省略する', async () => {
    const commit = vi.fn(async () => ({
      changedScopes: ['conversations'] as const,
      revision: 8,
    }))
    const dataPlane = createIndexedDbAiConversationHistoryDataPlane({
      isRevisionConflict: () => false,
      reader: { readConsistentSnapshot: async () => createSnapshot() },
      selectionStorage: {
        get: vi.fn(async () => ({})),
        set: vi.fn(async () => {}),
      },
      unitOfWork: { commit },
    })

    await dataPlane.change({
      activeConversationId: 'conversation-2',
      put: [
        {
          conversation: {
            createdAt: 30,
            id: 'conversation-2',
            messages: [
              {
                content: 'Answer',
                id: 'message-2',
                reasoning: undefined,
                role: 'assistant',
              },
            ],
            title: 'Next',
            updatedAt: 40,
          },
        },
      ],
    })

    expect(commit).toHaveBeenCalledWith(
      expect.objectContaining({
        messages: expect.objectContaining({
          put: [
            expect.objectContaining({
              value: {
                content: 'Answer',
                id: 'message-2',
                role: 'assistant',
              },
            }),
          ],
        }),
      }),
      { expectedRevision: 7 },
    )
  })

  it('不正または重複した会話をcommit前に拒否する', async () => {
    const commit = vi.fn()
    const dataPlane = createIndexedDbAiConversationHistoryDataPlane({
      isRevisionConflict: () => false,
      reader: { readConsistentSnapshot: async () => createSnapshot() },
      selectionStorage: {
        get: async () => ({}),
        set: async () => {},
      },
      unitOfWork: { commit },
    })

    await expect(
      dataPlane.change({
        activeConversationId: '',
        put: [{ conversation: { id: 'invalid' } }],
      }),
    ).rejects.toThrow('not JSON-safe or valid')
    await expect(
      dataPlane.change({
        activeConversationId: 'duplicate',
        put: [
          {
            conversation: {
              createdAt: 1,
              id: 'duplicate',
              messages: [],
              title: 'A',
              updatedAt: 1,
            },
          },
          {
            conversation: {
              createdAt: 2,
              id: 'duplicate',
              messages: [],
              title: 'B',
              updatedAt: 2,
            },
          },
        ],
      }),
    ).rejects.toThrow('IDs must be unique')
    expect(commit).not.toHaveBeenCalled()
  })
})
