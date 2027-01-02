export {
  isConversationSearchActive,
  searchConversations,
} from './domain/conversationSearch'
export type {
  AiChatHistorySearchExcerpt,
  AiChatHistorySearchResult,
  AiChatHistorySearchSegment,
  AiChatHistorySearchSource,
} from './domain/conversationSearch'
export {
  buildConversationTitle,
  createConversationRecord,
  interruptStreamingMessage,
  normalizeConversationHistory,
} from './domain/conversation'
export type {
  ConversationMessage,
  ConversationRecord,
} from './domain/conversation'
export { assertReadableConversations } from './domain/storedConversation'
export { createConversationHistoryService } from './application/services/ConversationHistoryService'
export type {
  ConversationHistoryChange,
  ConversationHistoryState,
} from './application/services/ConversationHistoryService'
export type {
  AiConversationHistoryChangeResult,
  AiConversationHistoryData,
  AiConversationHistoryDataPlane,
} from './application/ports/ConversationHistoryRepositoryPort'

export {
  DEFAULT_SAVED_URL_PAGE,
  DEFAULT_SAVED_URL_PAGE_SIZE,
  MAX_SAVED_URL_PAGE_SIZE,
  createSavedUrlMonthQueries,
  listSavedUrlPage,
  normalizeSavedUrlPageOptions,
  paginateSavedUrlRecords,
  paginateValues,
  searchSavedUrls,
  searchSavedUrlsPage,
  sortSavedUrlRecords,
} from './domain/savedUrlQuery'
export type {
  SavedUrlPage,
  SavedUrlPageOptions,
  SavedUrlRecord,
  SavedUrlSortDirection,
} from './domain/savedUrlQuery'
export {
  MAX_UNTRUSTED_SAVED_URL_FIELD_LENGTH,
  RECENT_SAVED_URL_CONTEXT_LIMIT,
  UNTRUSTED_SAVED_URL_DATA_CLOSE,
  UNTRUSTED_SAVED_URL_DATA_OPEN,
  buildSavedUrlContextSummary,
  sanitizeUntrustedSavedUrlText,
} from './domain/untrustedSavedUrlData'
export type { SavedUrlContextMessages } from './domain/untrustedSavedUrlData'
export {
  createToolTraces,
  createToolTracesFromParts,
  mergeToolTraces,
} from './domain/toolTrace'
export type {
  AiChatToolTraceLike,
  ToolCallLike,
  ToolExecutionResultLike,
  ToolResultLike,
} from './domain/toolTrace'
export {
  getChartsFromToolTraces,
  isChartSpec,
  isRenderableChartSpec,
  shouldFallbackToInterestCharts,
} from './domain/chartSpec'
export type {
  AiChartAxisFormat,
  AiChartDatum,
  AiChartSeries,
  AiChartSpec,
  AiChartType,
} from './domain/chartSpec'
export {
  AiChatProviderError,
  classifyAiChatError,
  isAbortError,
  isConnectionError,
  isForbiddenError,
} from './domain/aiChatError'
export type { AiChatErrorKind } from './domain/aiChatError'
export { validateOrganizationProposal } from './domain/organizationProposal'
export { createRunAiChatService } from './application/services/RunAiChatService'
export type {
  AiChatStepUpdate,
  EmptyAnswerReason,
  RunAiChatDeps,
  RunAiChatInput,
  RunAiChatResult,
} from './application/services/RunAiChatService'
export type {
  LlmGenerateRequest,
  LlmGenerateResult,
  LlmModelCatalogPort,
  LlmModelOption,
  LlmProviderMessage,
  LlmProviderMessagePart,
  LlmProviderPort,
  LlmProviderStep,
} from './application/ports/LlmProviderPort'
export type {
  AiChatToolCallStart,
  AiChatToolCallStartHandler,
  AiChatToolSet,
} from './application/ports/AiChatToolPort'
export type { SavedUrlReadPort } from './application/ports/SavedUrlReadPort'
export {
  createPromptPolicy,
  renderSystemPrompt,
  normalizePromptName,
  DEFAULT_AI_SYSTEM_PROMPT_PRESET_ID,
  MAX_AI_SYSTEM_PROMPT_PRESETS,
  MAX_AI_SYSTEM_PROMPT_NAME_LENGTH,
  SAVED_URL_CONTEXT_PLACEHOLDER,
} from './domain/systemPromptPolicy'
