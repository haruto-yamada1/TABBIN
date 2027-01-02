import type { JsonValue } from '@/lib/persistence/jsonValue'

export type PersistenceJsonRecord = {
  readonly id: string
  readonly updatedAt: number
  readonly value: JsonValue
}
export type PersistenceMessageRecord = {
  readonly conversationId: string
  readonly createdAt: number
  readonly id: string
  readonly value: JsonValue
}

export type RecordLike = Record<string, unknown>

export type MessageValue = RecordLike & { readonly id: string }
export type ConversationValue = {
  readonly createdAt: number
  readonly id: string
  readonly messages: readonly MessageValue[]
  readonly title: string
  readonly updatedAt: number
}

export const isRecord = (value: unknown): value is RecordLike =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const isTimestamp = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

const readOptionalMessageIds = (
  value: unknown,
): readonly string[] | undefined => {
  if (value === undefined) {
    return undefined
  }
  if (!Array.isArray(value)) {
    throw new TypeError('AI conversation record is invalid.')
  }
  const messageIds: string[] = []
  for (const id of value) {
    if (typeof id !== 'string') {
      throw new TypeError('AI conversation record is invalid.')
    }
    messageIds.push(id)
  }
  if (new Set(messageIds).size !== messageIds.length) {
    throw new TypeError('AI conversation record is invalid.')
  }
  return messageIds
}

const readConversationValue = (
  record: PersistenceJsonRecord,
): {
  readonly createdAt: number
  readonly messageIds?: readonly string[]
  readonly title: string
} => {
  if (
    !isRecord(record.value) ||
    !isTimestamp(record.value.createdAt) ||
    typeof record.value.title !== 'string'
  ) {
    throw new TypeError('AI conversation record is invalid.')
  }
  const messageIds = readOptionalMessageIds(record.value.messageIds)
  return {
    createdAt: record.value.createdAt,
    ...(messageIds ? { messageIds } : {}),
    title: record.value.title,
  }
}

const readMessageValue = (record: PersistenceMessageRecord): MessageValue => {
  if (
    !isRecord(record.value) ||
    record.value.id !== record.id ||
    typeof record.value.content !== 'string' ||
    (record.value.role !== 'assistant' && record.value.role !== 'user')
  ) {
    throw new TypeError('AI conversation message record is invalid.')
  }
  return { ...record.value, id: record.id }
}

export const groupMessagesByConversation = (
  messages: readonly PersistenceMessageRecord[],
): Map<string, readonly PersistenceMessageRecord[]> => {
  const messagesByConversation = new Map<string, PersistenceMessageRecord[]>()
  for (const message of messages) {
    const current = messagesByConversation.get(message.conversationId) ?? []
    current.push(message)
    messagesByConversation.set(message.conversationId, current)
  }
  return messagesByConversation
}

export const materializeConversation = (
  record: PersistenceJsonRecord,
  storedMessages: readonly PersistenceMessageRecord[],
): ConversationValue => {
  const value = readConversationValue(record)
  let orderedMessages: readonly PersistenceMessageRecord[]
  if (value.messageIds) {
    const messagesById = new Map(
      storedMessages.map((message) => [message.id, message]),
    )
    if (
      messagesById.size !== storedMessages.length ||
      value.messageIds.length !== storedMessages.length
    ) {
      throw new TypeError('AI conversation message order is invalid.')
    }
    orderedMessages = value.messageIds.map((id) => {
      const message = messagesById.get(id)
      if (!message) {
        throw new TypeError('AI conversation message order is invalid.')
      }
      return message
    })
  } else {
    orderedMessages = storedMessages.toSorted(
      (left, right) =>
        left.createdAt - right.createdAt || left.id.localeCompare(right.id),
    )
  }
  return {
    createdAt: value.createdAt,
    id: record.id,
    messages: orderedMessages.map(readMessageValue),
    title: value.title,
    updatedAt: record.updatedAt,
  }
}

/**
 * 保存した後に、すべての会話を画面から読み込めることを確かめる。
 *
 * 1件でも読み込めない会話があると履歴全体を読み込めないため、外部のデータで
 * 置き換える前に呼ぶ。条件が読み込み側とずれないよう、同じ関数で組み立てる。
 * 属する会話のないメッセージは、どの画面にも現れず保存もできないため拒否する。
 */
export const assertReadableConversations = ({
  conversations,
  messages,
}: {
  readonly conversations: readonly PersistenceJsonRecord[]
  readonly messages: readonly PersistenceMessageRecord[]
}): void => {
  const messagesByConversation = groupMessagesByConversation(messages)
  for (const record of conversations) {
    materializeConversation(record, messagesByConversation.get(record.id) ?? [])
    messagesByConversation.delete(record.id)
  }
  if (messagesByConversation.size > 0) {
    throw new TypeError('AI conversation message has no conversation.')
  }
}
