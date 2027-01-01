import {
  getAiConversationHistoryDataPlane,
  subscribeAiConversationHistory,
} from '@/app/composition/aiConversationHistoryDataPlane'
import {
  buildConversationTitle as buildTitle,
  createConversationRecord as createRecord,
  createConversationHistoryService,
} from '@/contexts/ai-chat/public-api'
import type {
  AiConversationHistoryChangeResult,
  ConversationHistoryChange as HistoryChange,
  ConversationHistoryState as HistoryState,
} from '@/contexts/ai-chat/public-api'
import type {
  AiChatConversation,
  AiChatConversationMessage,
} from '@/features/ai-chat/types'
import { getMessage } from '@/features/i18n/lib/language'

export type ConversationHistoryState = HistoryState<AiChatConversationMessage>
type ConversationHistoryChange = HistoryChange<AiChatConversationMessage>
const DEFAULT_CONVERSATION_TITLE = getMessage('ja', 'aiChat.newConversation')
const DEFAULT_INTERRUPTED_RESPONSE_MESSAGE = getMessage(
  'en',
  'aiChat.interruptedResponse',
)

const HEX_RADIX = 16

const createConversationId = (): string =>
  `conversation-${Date.now()}-${Math.random().toString(HEX_RADIX).slice(2)}`

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isConversation = (value: unknown): value is AiChatConversation =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.title === 'string' &&
  typeof value.createdAt === 'number' &&
  typeof value.updatedAt === 'number' &&
  Array.isArray(value.messages) &&
  value.messages.every(
    (message: unknown) =>
      isRecord(message) &&
      typeof message.id === 'string' &&
      typeof message.content === 'string' &&
      (message.role === 'user' || message.role === 'assistant'),
  )

export const toPlainTextPreview = (content: string): string =>
  content
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(
      /^[ \t]*\|?(?:[ \t]*:?-{3,}:?[ \t]*\|)+(?:[ \t]*:?-{3,}:?)?[ \t]*$/gm,
      '',
    )
    .replace(/^[ \t]*\|.*$/gm, (row) => row.replaceAll('|', ' '))
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()

export const buildConversationTitle = (
  messages: AiChatConversationMessage[],
  defaultTitle = DEFAULT_CONVERSATION_TITLE,
): string => buildTitle(messages, defaultTitle)
export const createConversationRecord = ({
  defaultTitle = DEFAULT_CONVERSATION_TITLE,
  id = createConversationId(),
  messages = [],
  now = Date.now(),
}: {
  defaultTitle?: string
  id?: string
  messages?: AiChatConversationMessage[]
  now?: number
} = {}): AiChatConversation => createRecord({ defaultTitle, id, messages, now })

const createService = () =>
  createConversationHistoryService<AiChatConversationMessage>({
    repository: getAiConversationHistoryDataPlane(),
    now: () => Date.now(),
    newId: createConversationId,
    parseConversation: isConversation,
  })

export const loadConversationHistory = async (
  defaultTitle = DEFAULT_CONVERSATION_TITLE,
  interruptedMessage = DEFAULT_INTERRUPTED_RESPONSE_MESSAGE,
): Promise<ConversationHistoryState> =>
  createService().load(defaultTitle, interruptedMessage)
/** 中断された回答の書き換えや会話の新規作成をせず、保存済みの会話だけを読む。 */
export const readStoredConversations = async (): Promise<
  AiChatConversation[]
> => createService().readConversations()
export const saveConversationHistory = async (
  change: ConversationHistoryChange,
): Promise<AiConversationHistoryChangeResult> => createService().save(change)
export const subscribeConversationHistory = (
  listener: () => void,
): (() => void) => subscribeAiConversationHistory(listener)
