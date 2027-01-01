import type { AiChatConversation } from '@/features/ai-chat/types'

const isSameContent = (
  left: AiChatConversation,
  right: AiChatConversation,
): boolean => JSON.stringify(left) === JSON.stringify(right)

/**
 * 保存データの会話一覧を画面へ取り込む。画面だけにある変更は残し、
 * 内容が同じ会話は元の object を返して、表示中の会話を不要に初期化しない。
 */
export const reconcileConversations = ({
  generatingConversationId,
  lastKnown,
  local,
  stored,
}: {
  /** この画面で回答を生成している会話。完了時の保存で統合するため、途中では差し替えない。 */
  readonly generatingConversationId: string | null
  /** 画面が最後に保存データとして確認した内容。 */
  readonly lastKnown: ReadonlyMap<string, AiChatConversation>
  readonly local: readonly AiChatConversation[]
  readonly stored: readonly AiChatConversation[]
}): AiChatConversation[] => {
  const localById = new Map(
    local.map((conversation) => [conversation.id, conversation]),
  )
  const storedIds = new Set(stored.map(({ id }) => id))
  const neverSaved = local.filter(
    ({ id }) => !storedIds.has(id) && !lastKnown.has(id),
  )
  return [
    ...stored.map((conversation) => {
      const current = localById.get(conversation.id)
      if (!current) {
        return conversation
      }
      const keepsCurrent =
        conversation.id === generatingConversationId ||
        current !== lastKnown.get(conversation.id) ||
        isSameContent(current, conversation)
      return keepsCurrent ? current : conversation
    }),
    ...neverSaved,
  ]
}
