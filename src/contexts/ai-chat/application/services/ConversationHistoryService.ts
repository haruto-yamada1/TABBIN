import type {
  AiConversationHistoryChange,
  AiConversationHistoryChangeResult,
  AiConversationHistoryDataPlane,
} from '@/contexts/ai-chat/application/ports/ConversationHistoryRepositoryPort'
import {
  createConversationRecord,
  normalizeConversationHistory,
} from '@/contexts/ai-chat/domain/conversation'
import type {
  ConversationMessage,
  ConversationRecord,
} from '@/contexts/ai-chat/domain/conversation'

export type ConversationHistoryState<Message extends ConversationMessage> = {
  activeConversationId: string
  conversations: ConversationRecord<Message>[]
  /** 表示用に作っただけで、まだ保存していない会話。 */
  unsavedConversationId?: string
}

export type ConversationHistoryChange<Message extends ConversationMessage> =
  AiConversationHistoryChange<ConversationRecord<Message>>

type ConversationHistoryDeps<Message extends ConversationMessage> = {
  readonly repository: AiConversationHistoryDataPlane
  readonly now: () => number
  readonly newId: () => string
  readonly parseConversation: (
    value: unknown,
  ) => value is ConversationRecord<Message>
}

/** 入力・時計・ID・repositoryを注入した履歴UseCase。中断されたstreamだけを正規化する。 */
export const createConversationHistoryService = <
  Message extends ConversationMessage,
>(
  deps: ConversationHistoryDeps<Message>,
) => {
  const load = async (
    defaultTitle: string,
    interruptedMessage: string,
  ): Promise<ConversationHistoryState<Message>> => {
    const stored = await deps.repository.read()
    const conversations = stored.conversations.filter(deps.parseConversation)
    if (conversations.length === 0) {
      const conversation = createConversationRecord<Message>({
        defaultTitle,
        id: deps.newId(),
        messages: [],
        now: deps.now(),
      })
      return {
        activeConversationId: conversation.id,
        conversations: [conversation],
        unsavedConversationId: conversation.id,
      }
    }
    const normalized = normalizeConversationHistory({
      conversations,
      interruptedMessage,
    })
    // conversations は上の分岐で 1 件以上が保証され、正規化は件数・順序・ID を
    // 変えないため、先頭要素の ID が必ず fallback になる。空文字列も ID
    // として扱い、未設定値とはみなさない（移行前の先頭選択と一致させる）。
    const firstConversation = normalized.conversations[0]
    if (!firstConversation) {
      throw new Error('Normalized conversations must not be empty')
    }
    const firstId = firstConversation.id
    const activeConversationId =
      typeof stored.activeConversationId === 'string' &&
      normalized.conversations.some(
        (conversation) => conversation.id === stored.activeConversationId,
      )
        ? stored.activeConversationId
        : firstId
    if (normalized.hasChanges) {
      // 他の画面で回答が続いている場合があるため、読み込み後に保存された内容を優先する。
      await deps.repository.change({
        activeConversationId,
        put: normalized.conversations.flatMap((conversation, index) =>
          conversation === conversations[index]
            ? []
            : [
                {
                  conflictWinner: 'stored' as const,
                  conversation,
                  lastKnown: conversations[index],
                },
              ],
        ),
      })
    }
    return { activeConversationId, conversations: normalized.conversations }
  }
  const readConversations = async (): Promise<ConversationRecord<Message>[]> =>
    (await deps.repository.read()).conversations.filter(deps.parseConversation)
  const save = async (
    change: ConversationHistoryChange<Message>,
  ): Promise<AiConversationHistoryChangeResult> =>
    deps.repository.change(change)
  return { load, readConversations, save }
}
