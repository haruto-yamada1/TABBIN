import { useCallback, useEffect, useRef, useState } from 'react'

import { interruptStreamingMessage } from '@/contexts/ai-chat/public-api'
import {
  buildConversationTitle,
  createConversationRecord,
  loadConversationHistory,
  readStoredConversations,
  saveConversationHistory,
  subscribeConversationHistory,
  toPlainTextPreview,
} from '@/features/ai-chat/lib/conversation-history'
import { reconcileConversations } from '@/features/ai-chat/lib/conversation-sync'
import type {
  AiChatConversation,
  AiChatConversationMessage,
  AiChatHistoryItem,
} from '@/features/ai-chat/types'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { handlePromiseSettlement } from '@/utils/handlePromiseSettlement'

type ConversationHistoryState = {
  activeConversationId: string
  conversations: AiChatConversation[]
}

type GeneratingMessage = {
  conversationId: string
  messageId: string
}

type ConversationHistoryError = 'load' | 'save'

type UseSharedAiChatHistoryResult = {
  activeConversation: AiChatConversation | null
  createConversation: () => void
  deleteConversation: (conversationId: string) => void
  historyError: ConversationHistoryError | null
  historyItems: AiChatHistoryItem[]
  isLoading: boolean
  selectConversation: (conversationId: string) => void
  updateMessages: (messages: AiChatConversationMessage[]) => void
}

const EMPTY_HISTORY_ITEMS: AiChatHistoryItem[] = []

const sortConversationsByRecent = (
  conversations: AiChatConversation[],
): AiChatConversation[] =>
  conversations.toSorted((left, right) => {
    if (right.updatedAt !== left.updatedAt) {
      return right.updatedAt - left.updatedAt
    }

    if (right.createdAt !== left.createdAt) {
      return right.createdAt - left.createdAt
    }

    return right.id.localeCompare(left.id)
  })

const getConversationPreview = (
  conversation: AiChatConversation,
  defaultPreview: string,
): AiChatHistoryItem['preview'] => {
  const preview = toPlainTextPreview(
    conversation.messages.at(-1)?.content ?? '',
  )
  return preview.length > 0 ? preview : defaultPreview
}

const resolveCurrentConversationId = (
  activeConversationId: string | null,
  historyActiveConversationId: string,
): string => activeConversationId ?? historyActiveConversationId

const resolveNextActiveConversationId = ({
  activeConversationId,
  currentActiveConversationId,
  deletedConversationId,
  nextConversations,
  pendingConversationId,
}: {
  activeConversationId: string | null
  currentActiveConversationId: string
  deletedConversationId: string
  nextConversations: AiChatConversation[]
  pendingConversationId: string | null
}): string => {
  const firstConversation = nextConversations[0]
  if (!firstConversation) {
    return createConversationRecord().id
  }

  if (
    activeConversationId === deletedConversationId ||
    currentActiveConversationId === deletedConversationId
  ) {
    return firstConversation.id
  }

  if (
    pendingConversationId !== null &&
    activeConversationId === pendingConversationId
  ) {
    return pendingConversationId
  }

  return currentActiveConversationId
}

const findStreamingMessageId = (
  messages: readonly AiChatConversationMessage[],
  knownMessages: readonly AiChatConversationMessage[],
): string | undefined => {
  const knownIds = new Set(knownMessages.map(({ id }) => id))
  return messages.find(
    ({ id, isStreaming }) => isStreaming && !knownIds.has(id),
  )?.id
}

/** この画面が回答を生成している会話の ID。生成が終わっていれば null。 */
const findGeneratingConversationId = (
  conversations: readonly AiChatConversation[],
  generating: GeneratingMessage | null,
): string | null =>
  conversations.find(
    ({ id, messages }) =>
      id === generating?.conversationId &&
      messages.some(
        (message) => message.id === generating.messageId && message.isStreaming,
      ),
  )?.id ?? null

/**
 * 生成中の会話を離れると受信も止まるため、その回答を中断として残す。
 * 他の画面で生成中の回答は対象にしない。変更がなければ同じ state を返す。
 */
const interruptGeneration = (
  state: ConversationHistoryState,
  generating: GeneratingMessage | null,
  interruptedMessage: string,
): ConversationHistoryState => {
  const generatingId = findGeneratingConversationId(
    state.conversations,
    generating,
  )
  if (generatingId === null) {
    return state
  }
  return {
    ...state,
    conversations: state.conversations.map((conversation) =>
      conversation.id === generatingId
        ? {
            ...conversation,
            messages: conversation.messages.map((message) =>
              message.id === generating?.messageId
                ? interruptStreamingMessage(message, interruptedMessage)
                : message,
            ),
          }
        : conversation,
    ),
  }
}

const replaceConversationMessages = (
  conversation: AiChatConversation,
  messages: AiChatConversationMessage[],
  defaultTitle: string,
): AiChatConversation => ({
  ...conversation,
  messages,
  title: buildConversationTitle(messages, defaultTitle),
  updatedAt: Date.now(),
})

const useSharedAiChatHistory = (): UseSharedAiChatHistoryResult => {
  const { t } = useI18n()
  const newConversationTitle = t('aiChat.newConversation')
  const historyStartPrompt = t('aiChat.history.startPrompt')
  const interruptedResponseMessage = t('aiChat.interruptedResponse')
  const [historyState, setHistoryState] =
    useState<ConversationHistoryState | null>(null)
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(null)
  const [pendingConversationId, setPendingConversationId] = useState<
    string | null
  >(null)
  const [historyError, setHistoryError] =
    useState<ConversationHistoryError | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const historyStateRef = useRef<ConversationHistoryState | null>(null)
  const isMountedRef = useRef(false)
  const activeConversationIdRef = useRef<string | null>(null)
  const pendingConversationIdRef = useRef<string | null>(null)
  // 画面が最後に保存データとして確認した会話。削除後も残し、他の画面で
  // 削除された会話を新規作成と取り違えて復活させない。
  const lastKnownRef = useRef(new Map<string, AiChatConversation>())
  // 保存が済むまで残し、失敗した削除を次の保存でやり直す。
  const pendingDeletionsRef = useRef(new Set<string>())
  const generatingRef = useRef<GeneratingMessage | null>(null)
  const taskQueueRef = useRef<Promise<unknown> | null>(null)
  const latestSaveRef = useRef<Promise<void> | null>(null)
  const isSyncQueuedRef = useRef(false)

  const activateConversation = useCallback((id: string) => {
    activeConversationIdRef.current = id
    if (generatingRef.current?.conversationId !== id) {
      generatingRef.current = null
    }
    setActiveConversationId(id)
  }, [])
  const updatePendingConversation = useCallback((id: string | null) => {
    pendingConversationIdRef.current = id
    setPendingConversationId(id)
  }, [])

  /** 表示する会話が一覧にないときは、先頭の会話か新しい会話へ移る。 */
  const resolveDisplayedConversationId = useCallback(
    (displayedId: string, conversations: AiChatConversation[]): string => {
      if (
        displayedId === pendingConversationIdRef.current ||
        conversations.some(({ id }) => id === displayedId)
      ) {
        return displayedId
      }
      const [firstConversation] = conversations
      if (firstConversation) {
        return firstConversation.id
      }
      const { id } = createConversationRecord()
      updatePendingConversation(id)
      return id
    },
    [updatePendingConversation],
  )

  /** 読み込み・保存・再同期を順番に実行し、保存前の古い内容を取り込まない。 */
  const enqueueTask = useCallback(
    async <Result>(task: () => Promise<Result>): Promise<Result> => {
      const previous = taskQueueRef.current
      const queued = previous
        ? previous.catch(() => undefined).then(task)
        : task()
      taskQueueRef.current = queued
      return queued
    },
    [],
  )

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  useEffect(() => {
    let isCurrentLoad = true

    const loadHistory = enqueueTask(async () =>
      loadConversationHistory(newConversationTitle, interruptedResponseMessage),
    )
    void handlePromiseSettlement(
      loadHistory,
      (nextState) => {
        if (!isCurrentLoad) {
          return
        }

        const pendingDeletions = pendingDeletionsRef.current
        const conversations = sortConversationsByRecent(
          nextState.conversations.filter(({ id }) => !pendingDeletions.has(id)),
        )
        const loadedState = {
          activeConversationId: pendingDeletions.has(
            nextState.activeConversationId,
          )
            ? resolveDisplayedConversationId(
                nextState.activeConversationId,
                conversations,
              )
            : nextState.activeConversationId,
          conversations,
        }
        for (const conversation of loadedState.conversations) {
          if (conversation.id !== nextState.unsavedConversationId) {
            lastKnownRef.current.set(conversation.id, conversation)
          }
        }
        historyStateRef.current = loadedState
        setHistoryState(loadedState)
        activateConversation(loadedState.activeConversationId)
        setHistoryError(null)
        setIsLoading(false)
      },
      () => {
        if (!isCurrentLoad) {
          return
        }
        setHistoryError('load')
        setIsLoading(false)
      },
    )

    return () => {
      isCurrentLoad = false
    }
  }, [
    enqueueTask,
    interruptedResponseMessage,
    newConversationTitle,
    activateConversation,
    resolveDisplayedConversationId,
  ])

  const applyStoredConversations = useCallback(
    (storedConversations: AiChatConversation[]) => {
      const current = historyStateRef.current
      if (!current) {
        return
      }
      const stored = storedConversations.filter(
        ({ id }) => !pendingDeletionsRef.current.has(id),
      )
      const lastKnown = lastKnownRef.current
      const reconciled = reconcileConversations({
        generatingConversationId: findGeneratingConversationId(
          current.conversations,
          generatingRef.current,
        ),
        lastKnown,
        local: current.conversations,
        stored,
      })
      const adoptable = new Set(stored)
      for (const conversation of reconciled) {
        if (adoptable.has(conversation)) {
          lastKnown.set(conversation.id, conversation)
        }
      }

      const conversations = sortConversationsByRecent(reconciled)
      if (
        conversations.length === current.conversations.length &&
        conversations.every(
          (conversation, index) =>
            conversation === current.conversations[index],
        )
      ) {
        return
      }

      // 表示中の会話が他の画面で削除されたら、この画面で削除したときと同じ会話へ移る。
      const nextActiveConversationId = resolveDisplayedConversationId(
        resolveCurrentConversationId(
          activeConversationIdRef.current,
          current.activeConversationId,
        ),
        conversations,
      )
      const nextState = {
        activeConversationId: nextActiveConversationId,
        conversations,
      }
      historyStateRef.current = nextState
      setHistoryState(nextState)
      activateConversation(nextActiveConversationId)
    },
    [activateConversation, resolveDisplayedConversationId],
  )

  const enqueueSync = useCallback(() => {
    const queueSync = () => {
      if (isSyncQueuedRef.current) {
        return
      }
      isSyncQueuedRef.current = true
      const queuedSync = enqueueTask(async () => {
        isSyncQueuedRef.current = false
        return isMountedRef.current ? readStoredConversations() : null
      })
      const queuedTask = taskQueueRef.current
      void handlePromiseSettlement(
        queuedSync,
        (stored) => {
          if (!stored || !isMountedRef.current) {
            return
          }
          if (taskQueueRef.current !== queuedTask) {
            // 読み取り中に始まった保存の結果まで含めて読み直す。
            queueSync()
            return
          }
          applyStoredConversations(stored)
        },
        () => {
          // 表示中の履歴は保ち、次の変更通知か再フォーカスで読み直す。
        },
      )
    }
    queueSync()
  }, [applyStoredConversations, enqueueTask])

  useEffect(() => subscribeConversationHistory(enqueueSync), [enqueueSync])

  const saveChange = useCallback(
    async (state: ConversationHistoryState): Promise<void> => {
      const lastKnown = lastKnownRef.current
      const pendingDeletions = pendingDeletionsRef.current
      const deletedIds = [...pendingDeletions]
      // 前回の保存に失敗した会話も含める。未送信の空の会話は保存しない。
      const unsaved = state.conversations.filter((conversation) => {
        const known = lastKnown.get(conversation.id)
        return (
          !pendingDeletions.has(conversation.id) &&
          known !== conversation &&
          (known !== undefined || conversation.messages.length > 0)
        )
      })
      const { deletedElsewhereIds } = await saveConversationHistory({
        activeConversationId: state.activeConversationId,
        ...(deletedIds.length > 0 ? { delete: deletedIds } : {}),
        ...(unsaved.length > 0
          ? {
              put: unsaved.map((conversation) => {
                const known = lastKnown.get(conversation.id)
                return { conversation, ...(known ? { lastKnown: known } : {}) }
              }),
            }
          : {}),
      })
      for (const id of deletedIds) {
        pendingDeletions.delete(id)
      }
      const deletedElsewhere = new Set(deletedElsewhereIds)
      for (const conversation of unsaved) {
        if (!deletedElsewhere.has(conversation.id)) {
          lastKnown.set(conversation.id, conversation)
        }
      }
      if (deletedElsewhere.size > 0) {
        enqueueSync()
        throw new Error('The conversation was deleted on another screen.')
      }
    },
    [enqueueSync],
  )

  const enqueueSave = useCallback(
    (state: ConversationHistoryState) => {
      const queuedSave = enqueueTask(async () => saveChange(state))
      latestSaveRef.current = queuedSave
      setHistoryError((current) => (current === 'save' ? null : current))
      void handlePromiseSettlement(
        queuedSave,
        () => {
          if (isMountedRef.current && latestSaveRef.current === queuedSave) {
            setHistoryError((current) => (current === 'save' ? null : current))
          }
        },
        () => {
          if (isMountedRef.current) {
            setHistoryError('save')
          }
        },
      )
    },
    [enqueueTask, saveChange],
  )

  const persistHistory = useCallback(
    (
      update: (current: ConversationHistoryState) => ConversationHistoryState,
    ) => {
      const current = historyStateRef.current
      if (!current) {
        return
      }

      const nextState = update(current)
      const normalizedState = {
        ...nextState,
        conversations: sortConversationsByRecent(nextState.conversations),
      }
      historyStateRef.current = normalizedState
      setHistoryState(normalizedState)
      activateConversation(normalizedState.activeConversationId)
      enqueueSave(normalizedState)
    },
    [enqueueSave, activateConversation],
  )

  const createConversation = useCallback(() => {
    const conversation = createConversationRecord({
      defaultTitle: newConversationTitle,
    })
    const current = historyStateRef.current
    const interrupted =
      current &&
      interruptGeneration(
        current,
        generatingRef.current,
        interruptedResponseMessage,
      )
    // 新しい会話を開くだけなら保存しない。
    if (interrupted && interrupted !== current) {
      persistHistory(() => interrupted)
    }
    updatePendingConversation(conversation.id)
    activateConversation(conversation.id)
  }, [
    interruptedResponseMessage,
    newConversationTitle,
    activateConversation,
    persistHistory,
    updatePendingConversation,
  ])

  const deleteConversation = useCallback(
    (conversationId: string) => {
      const current = historyStateRef.current
      if (!current) {
        return
      }

      const nextConversations = sortConversationsByRecent(
        current.conversations.filter(
          (conversation) => conversation.id !== conversationId,
        ),
      )

      if (nextConversations.length === current.conversations.length) {
        return
      }

      const nextActiveConversationId = resolveNextActiveConversationId({
        activeConversationId,
        currentActiveConversationId: current.activeConversationId,
        deletedConversationId: conversationId,
        nextConversations,
        pendingConversationId,
      })

      if (nextConversations.length === 0) {
        updatePendingConversation(nextActiveConversationId)
      }

      const nextState = {
        activeConversationId: nextActiveConversationId,
        conversations: nextConversations,
      }

      historyStateRef.current = nextState
      setHistoryState(nextState)
      activateConversation(nextActiveConversationId)
      pendingDeletionsRef.current.add(conversationId)
      enqueueSave(nextState)
    },
    [
      activeConversationId,
      enqueueSave,
      pendingConversationId,
      activateConversation,
      updatePendingConversation,
    ],
  )

  const selectConversation = useCallback(
    (conversationId: string) => {
      updatePendingConversation(null)
      persistHistory((current) => {
        if (current.activeConversationId === conversationId) {
          return current
        }

        return {
          ...interruptGeneration(
            current,
            generatingRef.current,
            interruptedResponseMessage,
          ),
          activeConversationId: conversationId,
        }
      })
    },
    [interruptedResponseMessage, persistHistory, updatePendingConversation],
  )

  const updateMessages = useCallback(
    (messages: AiChatConversationMessage[]) => {
      if (!activeConversationId) {
        return
      }

      const hasStartedConversation = messages.some(
        (message) => message.content.trim().length > 0,
      )
      const streamingMessageId = findStreamingMessageId(
        messages,
        historyStateRef.current?.conversations.find(
          ({ id }) => id === activeConversationId,
        )?.messages ?? [],
      )
      if (streamingMessageId !== undefined) {
        generatingRef.current = {
          conversationId: activeConversationId,
          messageId: streamingMessageId,
        }
      }

      if (
        pendingConversationId &&
        activeConversationId === pendingConversationId
      ) {
        if (!hasStartedConversation) {
          return
        }

        const conversation = createConversationRecord({
          defaultTitle: newConversationTitle,
          id: pendingConversationId,
          messages,
        })

        updatePendingConversation(null)
        persistHistory((current) => {
          const existingConversation = current.conversations.find(
            (currentConversation) =>
              currentConversation.id === pendingConversationId,
          )

          return {
            activeConversationId: conversation.id,
            conversations: existingConversation
              ? current.conversations.map((currentConversation) =>
                  currentConversation.id === pendingConversationId
                    ? replaceConversationMessages(
                        currentConversation,
                        messages,
                        newConversationTitle,
                      )
                    : currentConversation,
                )
              : [conversation, ...current.conversations],
          }
        })
        return
      }

      persistHistory((current) => ({
        ...current,
        conversations: current.conversations.map((conversation) =>
          conversation.id === activeConversationId
            ? replaceConversationMessages(
                conversation,
                messages,
                newConversationTitle,
              )
            : conversation,
        ),
      }))
    },
    [
      activeConversationId,
      newConversationTitle,
      pendingConversationId,
      persistHistory,
      updatePendingConversation,
    ],
  )

  if (!historyState) {
    return {
      activeConversation: null,
      createConversation,
      deleteConversation,
      historyError,
      historyItems: EMPTY_HISTORY_ITEMS,
      isLoading,
      selectConversation,
      updateMessages,
    }
  }

  const currentConversationId = resolveCurrentConversationId(
    activeConversationId,
    historyState.activeConversationId,
  )
  const conversations = sortConversationsByRecent(historyState.conversations)

  const activeConversation =
    pendingConversationId && currentConversationId === pendingConversationId
      ? createConversationRecord({
          defaultTitle: newConversationTitle,
          id: pendingConversationId,
        })
      : (conversations.find(
          (conversation) => conversation.id === currentConversationId,
        ) ??
        conversations[0] ??
        null)
  const historyItems = conversations.map((conversation) => ({
    id: conversation.id,
    isActive: conversation.id === currentConversationId,
    messages: conversation.messages,
    preview: getConversationPreview(conversation, historyStartPrompt),
    title: conversation.title,
    updatedAt: conversation.updatedAt,
  }))

  return {
    activeConversation,
    createConversation,
    deleteConversation,
    historyError,
    historyItems,
    isLoading,
    selectConversation,
    updateMessages,
  }
}

export {
  resolveCurrentConversationId,
  resolveNextActiveConversationId,
  useSharedAiChatHistory,
}
export type { ConversationHistoryError }
