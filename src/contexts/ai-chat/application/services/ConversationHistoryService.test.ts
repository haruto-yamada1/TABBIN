import { describe, expect, it, vi } from 'vitest'
import { createConversationHistoryService } from './ConversationHistoryService'
import type { ConversationMessage, ConversationRecord } from '../../domain/conversation'

describe('ConversationHistoryService', () => {
  it('uses only the injected repository, time and ID for a new conversation', async () => {
    const replace = vi.fn()
    const service = createConversationHistoryService<ConversationMessage>({
      repository: { read: async () => ({ activeConversationId: null, conversations: [] }), replace },
      now: () => 10,
      newId: () => 'new',
      parseConversation: (_value): _value is ConversationRecord<ConversationMessage> => false,
    })
    await expect(service.load('New', 'Interrupted')).resolves.toEqual({
      activeConversationId: 'new',
      conversations: [{ createdAt: 10, updatedAt: 10, id: 'new', title: 'New', messages: [] }],
    })
    expect(replace).not.toHaveBeenCalled()
  })
})
