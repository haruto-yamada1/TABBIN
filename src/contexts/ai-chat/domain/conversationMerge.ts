type MergeableConversation<Message extends { readonly id: string }> = {
  readonly createdAt: number
  readonly id: string
  readonly messages: readonly Message[]
  readonly title: string
  readonly updatedAt: number
}

/** 同じメッセージが画面と保存データの両方で変わったときに、どちらを残すか。 */
export type ConversationConflictWinner = 'screen' | 'stored'

const isSame = (left: unknown, right: unknown): boolean =>
  JSON.stringify(left) === JSON.stringify(right)

const indexById = <Message extends { readonly id: string }>(
  messages: readonly Message[],
): ReadonlyMap<string, Message> =>
  new Map(messages.map((message) => [message.id, message]))

const mergeMessages = <Message extends { readonly id: string }>({
  conflictWinner,
  lastKnown,
  next,
  stored,
}: {
  readonly conflictWinner: ConversationConflictWinner
  readonly lastKnown: readonly Message[]
  readonly next: readonly Message[]
  readonly stored: readonly Message[]
}): Message[] => {
  const lastKnownById = indexById(lastKnown)
  const storedById = indexById(stored)
  const merged: Message[] = []
  for (const message of next) {
    const known = lastKnownById.get(message.id)
    const current = storedById.get(message.id)
    const changedElsewhere = known !== undefined && !isSame(current, known)
    const usesScreen =
      !isSame(message, known) &&
      !(changedElsewhere && conflictWinner === 'stored')
    const winner = usesScreen ? message : current
    if (winner) {
      merged.push(winner)
    }
  }
  // 他の画面が追加したメッセージは、保存済みの並びで直前にあるものの後ろへ残す。
  let insertAt = 0
  for (const message of stored) {
    const index = merged.findIndex(({ id }) => id === message.id)
    if (index !== -1) {
      insertAt = index + 1
    } else if (!lastKnownById.has(message.id)) {
      merged.splice(insertAt, 0, message)
      insertAt += 1
    }
  }
  return merged
}

/**
 * 画面が最後に確認した内容 (lastKnown) からの変更だけを、現在の保存データへ反映する。
 * 画面が知らない追加や変更は、画面の古い内容で上書きしない (#1270)。
 */
export const mergeConversation = <Message extends { readonly id: string }>({
  conflictWinner = 'screen',
  lastKnown,
  next,
  stored,
}: {
  readonly conflictWinner?: ConversationConflictWinner
  readonly lastKnown: MergeableConversation<Message> | undefined
  readonly next: MergeableConversation<Message>
  readonly stored: MergeableConversation<Message>
}): MergeableConversation<Message> => ({
  createdAt:
    next.createdAt === lastKnown?.createdAt ? stored.createdAt : next.createdAt,
  id: stored.id,
  messages: mergeMessages({
    conflictWinner,
    lastKnown: lastKnown?.messages ?? [],
    next: next.messages,
    stored: stored.messages,
  }),
  title: next.title === lastKnown?.title ? stored.title : next.title,
  updatedAt: Math.max(next.updatedAt, stored.updatedAt),
})
