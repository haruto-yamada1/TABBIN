export { isConversationSearchActive, searchConversations } from './domain/conversationSearch'
export type {
  AiChatHistorySearchExcerpt,
  AiChatHistorySearchResult,
  AiChatHistorySearchSegment,
  AiChatHistorySearchSource,
} from './domain/conversationSearch'
export { buildConversationTitle, createConversationRecord, normalizeConversationHistory } from './domain/conversation'
export type { ConversationMessage, ConversationRecord } from './domain/conversation'
export { createConversationHistoryService } from './application/services/ConversationHistoryService'
export type { ConversationHistoryState } from './application/services/ConversationHistoryService'
export type { AiConversationHistoryData, AiConversationHistoryDataPlane } from './application/ports/ConversationHistoryRepository'
