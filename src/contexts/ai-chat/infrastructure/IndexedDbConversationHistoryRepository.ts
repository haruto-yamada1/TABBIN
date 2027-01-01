import type {
  AiConversationHistoryChange,
  AiConversationHistoryDataPlane,
  AiConversationHistoryStorage,
  AiConversationWrite,
} from '@/contexts/ai-chat/application/ports/ConversationHistoryRepositoryPort'
import { mergeConversation } from '@/contexts/ai-chat/domain/conversationMerge'
import { isJsonValue } from '@/lib/persistence/jsonValue'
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

type ConversationSnapshot = {
  readonly conversations: readonly PersistenceJsonRecord[]
  readonly messages: readonly PersistenceMessageRecord[]
  readonly revision: number
}
type ConversationSnapshotReader = {
  readonly readConsistentSnapshot: () => Promise<ConversationSnapshot>
}
type RecordMutation<Value> = {
  readonly delete?: readonly string[]
  readonly put?: readonly Value[]
}
type ConversationWritePlan = {
  readonly conversations: RecordMutation<PersistenceJsonRecord>
  readonly messages: RecordMutation<PersistenceMessageRecord>
}
type ConversationWriter = {
  readonly commit: (
    plan: ConversationWritePlan,
    options: { readonly expectedRevision: number },
  ) => Promise<unknown>
}
const ACTIVE_CONVERSATION_ID_KEY = 'activeAiChatConversationId'
// revision は全データで共有するため、他の画面の無関係な保存とも競合する。
const MAX_COMMIT_ATTEMPTS = 5

type RecordLike = Record<string, unknown>

type MessageValue = RecordLike & { readonly id: string }
type ConversationValue = {
  readonly createdAt: number
  readonly id: string
  readonly messages: readonly MessageValue[]
  readonly title: string
  readonly updatedAt: number
}

const isRecord = (value: unknown): value is RecordLike =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isTimestamp = (value: unknown): value is number =>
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

const groupMessagesByConversation = (
  messages: readonly PersistenceMessageRecord[],
): ReadonlyMap<string, readonly PersistenceMessageRecord[]> => {
  const messagesByConversation = new Map<string, PersistenceMessageRecord[]>()
  for (const message of messages) {
    const current = messagesByConversation.get(message.conversationId) ?? []
    current.push(message)
    messagesByConversation.set(message.conversationId, current)
  }
  return messagesByConversation
}

const materializeConversation = (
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

const normalizeJsonValue = (
  value: RecordLike,
): PersistenceMessageRecord['value'] => {
  try {
    const serialized = JSON.stringify(value)
    const normalized: unknown = JSON.parse(serialized)
    if (isJsonValue(normalized)) {
      return normalized
    }
  } catch {
    throw new TypeError('AI conversation message is not JSON-safe.')
  }
  throw new TypeError('AI conversation message is not JSON-safe.')
}

const readConversationMessageInput = (message: unknown): MessageValue => {
  if (
    !isRecord(message) ||
    typeof message.id !== 'string' ||
    typeof message.content !== 'string' ||
    (message.role !== 'assistant' && message.role !== 'user')
  ) {
    throw new TypeError('AI conversation message is invalid.')
  }
  const normalizedMessage = normalizeJsonValue(message)
  if (
    !isRecord(normalizedMessage) ||
    typeof normalizedMessage.id !== 'string' ||
    typeof normalizedMessage.content !== 'string' ||
    (normalizedMessage.role !== 'assistant' &&
      normalizedMessage.role !== 'user')
  ) {
    throw new TypeError('AI conversation message is invalid.')
  }
  return { ...normalizedMessage, id: normalizedMessage.id }
}

const readConversationInput = (value: unknown): ConversationValue => {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.title !== 'string' ||
    !isTimestamp(value.createdAt) ||
    !isTimestamp(value.updatedAt) ||
    !Array.isArray(value.messages)
  ) {
    throw new TypeError('AI conversation is not JSON-safe or valid.')
  }
  const messages = value.messages.map(readConversationMessageInput)
  if (new Set(messages.map(({ id }) => id)).size !== messages.length) {
    throw new TypeError('AI conversation message IDs must be unique.')
  }
  return {
    createdAt: value.createdAt,
    id: value.id,
    messages,
    title: value.title,
    updatedAt: value.updatedAt,
  }
}

const recordsEqual = (left: unknown, right: unknown): boolean =>
  JSON.stringify(left) === JSON.stringify(right)

const assertUniqueConversationIds = ({
  delete: deletedIds = [],
  put = [],
}: {
  readonly delete?: readonly string[]
  readonly put?: readonly { readonly next: ConversationValue }[]
}): void => {
  const ids = [...deletedIds, ...put.map(({ next }) => next.id)]
  if (new Set(ids).size !== ids.length) {
    throw new TypeError('AI conversation IDs must be unique.')
  }
}

const readWrite = (write: AiConversationWrite) => ({
  conflictWinner: write.conflictWinner,
  lastKnown:
    write.lastKnown === undefined
      ? undefined
      : readConversationInput(write.lastKnown),
  next: readConversationInput(write.conversation),
})

const mergeWithStored = (
  { conflictWinner, lastKnown, next }: ReturnType<typeof readWrite>,
  storedRecord: PersistenceJsonRecord | undefined,
  storedMessages: readonly PersistenceMessageRecord[],
): ConversationValue =>
  storedRecord
    ? mergeConversation({
        ...(conflictWinner ? { conflictWinner } : {}),
        lastKnown,
        next,
        stored: materializeConversation(storedRecord, storedMessages),
      })
    : next

const toConversationRecord = (
  conversation: ConversationValue,
): PersistenceJsonRecord => ({
  id: conversation.id,
  updatedAt: conversation.updatedAt,
  value: {
    createdAt: conversation.createdAt,
    messageIds: conversation.messages.map(({ id }) => id),
    title: conversation.title,
  },
})

const toMessageRecords = (
  conversation: ConversationValue,
  storedMessages: ReadonlyMap<string, PersistenceMessageRecord>,
): PersistenceMessageRecord[] =>
  conversation.messages.map((message) => ({
    conversationId: conversation.id,
    createdAt:
      storedMessages.get(message.id)?.createdAt ?? conversation.createdAt,
    id: message.id,
    value: normalizeJsonValue(message),
  }))

/** message store の key は ID だけなので、別の会話のメッセージを奪わせない。 */
const assertMessageOwners = (
  messages: readonly PersistenceMessageRecord[],
  remainingMessages: readonly PersistenceMessageRecord[],
): void => {
  const owners = new Map(
    remainingMessages.map(({ conversationId, id }) => [id, conversationId]),
  )
  for (const { conversationId, id } of messages) {
    if ((owners.get(id) ?? conversationId) !== conversationId) {
      throw new TypeError('AI conversation message IDs must be unique.')
    }
    owners.set(id, conversationId)
  }
}

const toMutation = <Value>(
  deletedIds: readonly string[],
  put: readonly Value[],
): RecordMutation<Value> => ({
  ...(deletedIds.length > 0 ? { delete: deletedIds } : {}),
  ...(put.length > 0 ? { put } : {}),
})

const planChange = (
  snapshot: ConversationSnapshot,
  { delete: requestedIds = [], put = [] }: AiConversationHistoryChange,
): {
  readonly deletedElsewhereIds: readonly string[]
  readonly plan: ConversationWritePlan
} => {
  const writes = put.map(readWrite)
  assertUniqueConversationIds({ delete: requestedIds, put: writes })

  const storedConversations = new Map(
    snapshot.conversations.map((record) => [record.id, record]),
  )
  const storedMessages = new Map(
    snapshot.messages.map((record) => [record.id, record]),
  )
  const messagesByConversation = groupMessagesByConversation(snapshot.messages)
  const isDeletedElsewhere = ({
    lastKnown,
    next,
  }: ReturnType<typeof readWrite>): boolean =>
    lastKnown !== undefined && !storedConversations.has(next.id)

  const merged = writes
    .filter((write) => !isDeletedElsewhere(write))
    .map((write) =>
      mergeWithStored(
        write,
        storedConversations.get(write.next.id),
        messagesByConversation.get(write.next.id) ?? [],
      ),
    )
  const messages = merged.flatMap((conversation) =>
    toMessageRecords(conversation, storedMessages),
  )
  const deletedIds = new Set(requestedIds)
  assertMessageOwners(
    messages,
    snapshot.messages.filter(
      ({ conversationId }) => !deletedIds.has(conversationId),
    ),
  )

  const putIds = new Set(merged.map(({ id }) => id))
  const nextMessageIds = new Set(messages.map(({ id }) => id))
  const deletedMessageIds = snapshot.messages
    .filter(
      ({ conversationId, id }) =>
        !nextMessageIds.has(id) &&
        (deletedIds.has(conversationId) || putIds.has(conversationId)),
    )
    .map(({ id }) => id)
  return {
    deletedElsewhereIds: writes
      .filter(isDeletedElsewhere)
      .map(({ next }) => next.id),
    plan: {
      conversations: toMutation(
        requestedIds.filter((id) => storedConversations.has(id)),
        merged
          .map(toConversationRecord)
          .filter(
            (record) =>
              !recordsEqual(storedConversations.get(record.id), record),
          ),
      ),
      messages: toMutation(
        deletedMessageIds,
        messages.filter(
          (record) => !recordsEqual(storedMessages.get(record.id), record),
        ),
      ),
    },
  }
}

const hasMutation = ({ conversations, messages }: ConversationWritePlan) =>
  [conversations, messages].some(
    (mutation) => mutation.delete !== undefined || mutation.put !== undefined,
  )

export const createIndexedDbAiConversationHistoryDataPlane = ({
  isRevisionConflict,
  reader,
  selectionStorage,
  unitOfWork,
}: {
  readonly isRevisionConflict: (error: unknown) => boolean
  readonly reader: ConversationSnapshotReader
  readonly selectionStorage: AiConversationHistoryStorage
  readonly unitOfWork: ConversationWriter
}): AiConversationHistoryDataPlane => {
  /** 読み取りと保存の間に他の画面が保存したら、最新の内容で計画し直す。 */
  const commitChange = async (
    change: AiConversationHistoryChange,
    remainingAttempts = MAX_COMMIT_ATTEMPTS,
  ): Promise<readonly string[]> => {
    const snapshot = await reader.readConsistentSnapshot()
    const { deletedElsewhereIds, plan } = planChange(snapshot, change)
    if (!hasMutation(plan)) {
      return deletedElsewhereIds
    }
    try {
      await unitOfWork.commit(plan, { expectedRevision: snapshot.revision })
    } catch (error) {
      if (remainingAttempts <= 1 || !isRevisionConflict(error)) {
        throw error
      }
      return commitChange(change, remainingAttempts - 1)
    }
    return deletedElsewhereIds
  }

  return {
    change: async (change) => {
      const deletedElsewhereIds = await commitChange(change)
      if (!deletedElsewhereIds.includes(change.activeConversationId)) {
        await selectionStorage.set({
          [ACTIVE_CONVERSATION_ID_KEY]: change.activeConversationId,
        })
      }
      return { deletedElsewhereIds }
    },
    read: async () => {
      const [snapshot, selection] = await Promise.all([
        reader.readConsistentSnapshot(),
        selectionStorage.get(ACTIVE_CONVERSATION_ID_KEY),
      ])
      const messagesByConversation = groupMessagesByConversation(
        snapshot.messages,
      )
      return {
        activeConversationId: selection[ACTIVE_CONVERSATION_ID_KEY],
        conversations: snapshot.conversations.map((record) =>
          materializeConversation(
            record,
            messagesByConversation.get(record.id) ?? [],
          ),
        ),
      }
    },
  }
}
