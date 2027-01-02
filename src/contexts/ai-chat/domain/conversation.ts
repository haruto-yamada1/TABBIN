/** SDKやブラウザに依存しない会話の最小契約。追加メッセージ属性は保持する。 */
export type ConversationMessage = {
  id: string
  content: string
  role: 'user' | 'assistant'
  isStreaming?: boolean
}

export type ConversationRecord<Message extends ConversationMessage> = {
  createdAt: number
  id: string
  messages: Message[]
  title: string
  updatedAt: number
}

const MAX_TITLE_PREVIEW_LENGTH = 40

/** 最初の有効なuser messageからタイトルを生成する。 */
export const buildConversationTitle = (
  messages: readonly ConversationMessage[],
  defaultTitle: string,
): string => {
  const firstUserMessage = messages.find(
    (message) => message.role === 'user' && message.content.trim().length > 0,
  )
  return firstUserMessage
    ? firstUserMessage.content.trim().slice(0, MAX_TITLE_PREVIEW_LENGTH)
    : defaultTitle
}

export const createConversationRecord = <Message extends ConversationMessage>({
  defaultTitle,
  id,
  messages,
  now,
}: {
  defaultTitle: string
  id: string
  messages: Message[]
  now: number
}): ConversationRecord<Message> => ({
  createdAt: now,
  id,
  messages,
  title: buildConversationTitle(messages, defaultTitle),
  updatedAt: now,
})

const normalizeInterruptedMessageContent = (
  content: string,
  interruptedMessage: string,
): string => {
  const trimmedContent = content.trim()

  if (trimmedContent.length === 0) {
    return interruptedMessage
  }

  if (trimmedContent.includes(interruptedMessage)) {
    return content
  }

  return `${trimmedContent}\n\n${interruptedMessage}`
}

/** 生成中の回答を、中断したとわかる内容に変える。それ以外のmessageは同じ参照を返す。 */
export const interruptStreamingMessage = <Message extends ConversationMessage>(
  message: Message,
  interruptedMessage: string,
): Message =>
  message.role === 'assistant' && message.isStreaming === true
    ? {
        ...message,
        content: normalizeInterruptedMessageContent(
          message.content,
          interruptedMessage,
        ),
        isStreaming: false,
      }
    : message

export const normalizeConversationHistory = <
  Message extends ConversationMessage,
>({
  conversations,
  interruptedMessage,
}: {
  conversations: ConversationRecord<Message>[]
  interruptedMessage: string
}): {
  conversations: ConversationRecord<Message>[]
  hasChanges: boolean
} => {
  let hasChanges = false

  const normalizedConversations = conversations.map((conversation) => {
    const messages = conversation.messages.map((message) =>
      interruptStreamingMessage(message, interruptedMessage),
    )
    const conversationChanged = messages.some(
      (message, index) => message !== conversation.messages[index],
    )

    if (!conversationChanged) {
      return conversation
    }
    hasChanges = true

    return {
      ...conversation,
      messages,
    }
  })

  return {
    conversations: normalizedConversations,
    hasChanges,
  }
}
