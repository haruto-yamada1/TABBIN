import type { ConversationConflictWinner } from '@/contexts/ai-chat/domain/conversationMerge'

export type AiConversationHistoryData = {
  readonly activeConversationId: unknown
  readonly conversations: readonly unknown[]
}

export type AiConversationWrite<Conversation = unknown> = {
  readonly conflictWinner?: ConversationConflictWinner
  readonly conversation: Conversation
  /**
   * 画面が最後に保存データとして確認した内容。指定した会話が保存データに
   * なければ、他の画面で削除されたとみなして書き込まない。
   * 一度も保存していない会話では省略する。
   */
  readonly lastKnown?: Conversation
}

/** 会話ごとの追加・更新と明示的な削除。ここに含まれない会話には触れない。 */
export type AiConversationHistoryChange<Conversation = unknown> = {
  readonly activeConversationId: string
  readonly delete?: readonly string[]
  readonly put?: readonly AiConversationWrite<Conversation>[]
}

export type AiConversationHistoryChangeResult = {
  /** 他の画面で削除済みだったため、書き込まなかった会話。 */
  readonly deletedElsewhereIds: readonly string[]
}

export type AiConversationHistoryDataPlane = {
  readonly change: (
    change: AiConversationHistoryChange,
  ) => Promise<AiConversationHistoryChangeResult>
  readonly read: () => Promise<AiConversationHistoryData>
}

export type AiConversationHistoryStorage = {
  readonly get: (
    keys: string | readonly string[],
  ) => Promise<Record<string, unknown>>
  readonly set: (values: Record<string, unknown>) => Promise<void>
}
