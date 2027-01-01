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
  const readConversations = async (): Promise<ConversationRecord<Message>[]> =>
    (await deps.repository.read()).conversations.filter(deps.parseConversation)
  const toState = (
    conversations: ConversationRecord<Message>[],
    requestedActiveId: unknown,
    defaultTitle: string,
  ): ConversationHistoryState<Message> => {
    const [firstConversation] = conversations
    if (!firstConversation) {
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
    // 空文字列も ID として扱い、未設定値とはみなさない
    // （移行前の先頭選択と一致させる）。
    const activeConversation =
      conversations.find(({ id }) => id === requestedActiveId) ??
      firstConversation
    return { activeConversationId: activeConversation.id, conversations }
  }
  const load = async (
    defaultTitle: string,
    interruptedMessage: string,
  ): Promise<ConversationHistoryState<Message>> => {
    const stored = await deps.repository.read()
    const conversations = stored.conversations.filter(deps.parseConversation)
    const normalized = normalizeConversationHistory({
      conversations,
      interruptedMessage,
    })
    const state = toState(
      normalized.conversations,
      stored.activeConversationId,
      defaultTitle,
    )
    if (!normalized.hasChanges) {
      return state
    }
    // 他の画面で回答が続いている場合があるため、読み込み後に保存された内容を優先する。
    await deps.repository.change({
      activeConversationId: state.activeConversationId,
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
    // 保存側に残った回答や削除と表示を一致させるため、実際の内容を読み直す。
    return toState(
      await readConversations(),
      state.activeConversationId,
      defaultTitle,
    )
  }
  const save = async (
    change: ConversationHistoryChange<Message>,
  ): Promise<AiConversationHistoryChangeResult> =>
    deps.repository.change(change)
  return { load, readConversations, save }
}
