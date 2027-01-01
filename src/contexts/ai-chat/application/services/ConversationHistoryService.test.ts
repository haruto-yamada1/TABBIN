import { describe, expect, it, vi } from 'vitest'

import type {
  ConversationMessage,
  ConversationRecord,
} from '@/contexts/ai-chat/domain/conversation'

import { createConversationHistoryService } from './ConversationHistoryService'

describe('ConversationHistoryService', () => {
  it('uses only the injected repository, time and ID for a new conversation', async () => {
    const change = vi.fn()
    const service = createConversationHistoryService<ConversationMessage>({
      repository: {
        read: async () => ({ activeConversationId: null, conversations: [] }),
        change,
      },
      now: () => 10,
      newId: () => 'new',
      parseConversation: (
        _value,
      ): _value is ConversationRecord<ConversationMessage> => false,
    })
    await expect(service.load('New', 'Interrupted')).resolves.toEqual({
      activeConversationId: 'new',
      conversations: [
        { createdAt: 10, updatedAt: 10, id: 'new', title: 'New', messages: [] },
      ],
      unsavedConversationId: 'new',
    })
    expect(change).not.toHaveBeenCalled()
  })

  describe('when the stored conversations change during recovery', () => {
    const conversation = (
      id: string,
      content: string,
      isStreaming: boolean,
    ): ConversationRecord<ConversationMessage> => ({
      createdAt: 1,
      id,
      messages: [{ content, id: `${id}-a1`, isStreaming, role: 'assistant' }],
      title: id,
      updatedAt: 1,
    })
    const loadWhileStoredBecomes = async (
      afterRecovery: ConversationRecord<ConversationMessage>[],
    ) => {
      const service = createConversationHistoryService<ConversationMessage>({
        repository: {
          read: vi
            .fn()
            .mockResolvedValueOnce({
              activeConversationId: 'x',
              conversations: [
                conversation('x', 'partial', true),
                conversation('y', 'done', false),
              ],
            })
            .mockResolvedValueOnce({
              activeConversationId: 'x',
              conversations: afterRecovery,
            }),
          change: vi.fn().mockResolvedValue({ deletedElsewhereIds: [] }),
        },
        now: () => 10,
        newId: () => 'new',
        parseConversation: (
          _value,
        ): _value is ConversationRecord<ConversationMessage> => true,
      })
      return service.load('New', 'Interrupted')
    }

    it('returns the finished answer kept by the repository', async () => {
      const stored = [
        conversation('x', 'final', false),
        conversation('y', 'done', false),
      ]
      await expect(loadWhileStoredBecomes(stored)).resolves.toEqual({
        activeConversationId: 'x',
        conversations: stored,
      })
    })

    it('selects a remaining conversation when the active one was deleted', async () => {
      const stored = [conversation('y', 'done', false)]
      await expect(loadWhileStoredBecomes(stored)).resolves.toEqual({
        activeConversationId: 'y',
        conversations: stored,
      })
    })

    it('starts a new conversation when all of them were deleted', async () => {
      await expect(loadWhileStoredBecomes([])).resolves.toMatchObject({
        activeConversationId: 'new',
        conversations: [{ id: 'new', messages: [] }],
        unsavedConversationId: 'new',
      })
    })
  })
})
