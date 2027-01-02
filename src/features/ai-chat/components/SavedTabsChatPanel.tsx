import { ChevronDown } from 'lucide-react'
import { useCallback, useMemo } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { toast } from 'sonner'

import { Attachments } from '@/components/ai-elements/attachments'
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from '@/components/ai-elements/conversation'
import {
  Message,
  MessageContent,
  MessageResponse,
} from '@/components/ai-elements/message'
import type { PromptInputProps } from '@/components/ai-elements/prompt-input'
import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
} from '@/components/ai-elements/reasoning'
import { Shimmer } from '@/components/ai-elements/shimmer'
import {
  Source,
  Sources,
  SourcesContent,
  SourcesTrigger,
} from '@/components/ai-elements/sources'
import { Suggestion, Suggestions } from '@/components/ai-elements/suggestion'
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from '@/components/ai-elements/tool'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  ChatSetupGuide,
  OllamaErrorNotice,
} from '@/features/ai-chat/components/OllamaErrorNotice'
import type {
  OllamaErrorDetails,
  OllamaErrorPlatform,
} from '@/features/ai-chat/components/OllamaErrorNotice'
import { SavedTabsAssistantArtifacts } from '@/features/ai-chat/components/SavedTabsActionProposals'
import { SavedTabsChatAttachmentItem } from '@/features/ai-chat/components/SavedTabsChatAttachmentItem'
import { SavedTabsChatComposer } from '@/features/ai-chat/components/SavedTabsChatComposer'
import { SavedTabsChatHeader } from '@/features/ai-chat/components/SavedTabsChatHeader'
import type {
  AiChatAttachment,
  AiChatHistoryItem,
} from '@/features/ai-chat/types'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { cn } from '@/lib/utils'

import {
  getCurrentToolProgress,
  getMessageSources,
  getSourcesLabel,
  isToolTraceFailed,
  sanitizeReasoningForDisplay,
} from './savedTabsChat/messages'
import type { ChatMessage, TranslateFn } from './savedTabsChat/messages'
import { getAttachmentInputErrorMessage } from './savedTabsChat/streaming'
import { getSavedTabsChatAttachmentId } from './savedTabsChatAttachmentItem.helpers'

const EMPTY_PANEL_TOOL_TRACES: NonNullable<ChatMessage['toolTraces']> = []

type SavedTabsChatPanelProps = {
  activeSystemPromptId: string
  chatErrorMessage: string
  chatOllamaError?: OllamaErrorDetails
  historyItems: AiChatHistoryItem[]
  historyVariant: 'dropdown' | 'none' | 'sidebar-toggle'
  input: string
  layout: {
    cardStyle?: CSSProperties
    isCompactLayout: boolean
    isResizing: boolean
    mode: 'floating' | 'page'
    showCloseButton: boolean
  }
  status: {
    isConfigured: boolean
    isConversationCopied: boolean
    isCopyDisabled: boolean
    isLoadingModels: boolean
    isOpen: boolean
    isSavingModel: boolean
    isSubmitting: boolean
  }
  messages: ChatMessage[]
  modelName?: string
  modelOptions: { label: string; name: string }[] | undefined
  onClose: () => void
  onCopyConversation: () => void
  onDeleteHistoryItem?: (conversationId: string) => void
  onFetchModels: () => void
  onInputChange: (value: string) => void
  onOpenSystemPromptManager: () => void
  onResetConversation: () => void
  onResizeStart: (event: React.PointerEvent<HTMLButtonElement>) => void
  onSelectHistoryItem?: (conversationId: string) => void
  onSelectModel: (modelName: string) => Promise<boolean>
  onSelectSuggestion: (value: string) => void
  onSelectSystemPrompt: (promptId: string) => void
  onSubmit: PromptInputProps['onSubmit']
  onToggleHistory?: () => void
  platform: OllamaErrorPlatform
  title: string
  setupErrorMessage: string
  setupOllamaError?: OllamaErrorDetails
  systemPrompts: { id: string; name: string }[]
}

const AssistantMessageDiagnostics = ({
  isStreaming,
  reasoning,
  toolTraces = EMPTY_PANEL_TOOL_TRACES,
}: Pick<ChatMessage, 'isStreaming' | 'reasoning' | 'toolTraces'>) => {
  const { t } = useI18n()
  const getThinkingMessage = useCallback(
    () =>
      `${t('aiChat.reasoning')}${
        toolTraces.length > 0 ? ` / ${toolTraces.length}` : ''
      }`,
    [t, toolTraces.length],
  )
  // 小型モデルがツール呼び出し JSON をテキストとして出力した場合でも、
  // 生 JSON を直接表示せず要約文に置き換える（生データは下のツール詳細で確認できる）。
  const sanitizedReasoning = useMemo(
    () =>
      reasoning
        ? sanitizeReasoningForDisplay(
            reasoning,
            t('aiChat.toolTrace.hiddenToolCall'),
          )
        : { hiddenToolCallCount: 0, hiddenToolCalls: [], text: reasoning },
    [reasoning, t],
  )
  const displayReasoning = sanitizedReasoning.text
  const currentProgress = isStreaming
    ? getCurrentToolProgress(toolTraces, t)
    : undefined

  if (!reasoning && toolTraces.length === 0) {
    return null
  }

  return (
    <div className='flex flex-col gap-y-2 pl-1 wrap-break-word'>
      {displayReasoning ? (
        <Reasoning
          className='mb-0 rounded-md border border-border/70 bg-background/70 px-3 py-2'
          {...(isStreaming !== undefined ? { isStreaming } : {})}
        >
          <ReasoningTrigger getThinkingMessage={getThinkingMessage} />
          <ReasoningContent>{displayReasoning}</ReasoningContent>
        </Reasoning>
      ) : null}
      {currentProgress ? (
        <div
          aria-live='polite'
          className='pl-1 text-xs text-muted-foreground'
          data-testid='ai-chat-tool-progress'
        >
          <Shimmer duration={1}>{currentProgress}</Shimmer>
        </div>
      ) : null}
      {toolTraces.length > 0 ? (
        <div className='flex flex-col gap-y-2'>
          <p className='pl-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase'>
            {t('aiChat.toolsRun')}
          </p>
          {toolTraces.map((toolTrace) => (
            <div key={toolTrace.toolCallId}>
              <Tool className='mb-0 border-border/70 bg-background/70'>
                <ToolHeader
                  state={toolTrace.state}
                  title={toolTrace.title}
                  toolName={toolTrace.toolName}
                  type='dynamic-tool'
                />
                <ToolContent>
                  <ToolInput input={toolTrace.input} />
                  <ToolOutput
                    errorText={toolTrace.errorText}
                    output={toolTrace.output}
                  />
                </ToolContent>
              </Tool>
              {isToolTraceFailed(toolTrace) ? (
                <p
                  className='pt-1 pl-1 text-xs text-destructive'
                  data-testid='ai-chat-tool-failure-note'
                >
                  {t('aiChat.toolTrace.failureNote')}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {toolTraces.length === 0 &&
      sanitizedReasoning.hiddenToolCalls.length > 0 ? (
        <div className='flex flex-col gap-y-2'>
          <p className='pl-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase'>
            {t('aiChat.toolsRun')}
          </p>
          <details className='rounded-md border border-border/70 bg-background/70 px-3 py-2'>
            <summary className='cursor-pointer text-xs text-muted-foreground'>
              {t('aiChat.toolTrace.rawData')}
            </summary>
            <pre className='mt-2 overflow-x-auto text-xs wrap-break-word whitespace-pre-wrap'>
              {sanitizedReasoning.hiddenToolCalls.join('\n')}
            </pre>
          </details>
        </div>
      ) : null}
    </div>
  )
}

const renderChatPromptIntro = ({
  isCompactLayout,
  onSelectSuggestion,
  t,
}: {
  isCompactLayout: boolean
  onSelectSuggestion: (value: string) => void
  t: TranslateFn
}) => {
  const suggestions = [
    t('aiChat.suggestion.recentTabs'),
    t('aiChat.suggestion.favoriteContent'),
    t('aiChat.suggestion.recommendation'),
  ]
  const suggestionItems = suggestions.map((suggestion) => (
    <Suggestion
      className={
        isCompactLayout
          ? 'w-full justify-start text-left whitespace-normal'
          : undefined
      }
      key={suggestion}
      suggestion={suggestion}
      onClick={onSelectSuggestion}
    />
  ))

  return (
    <div className='flex shrink-0 flex-col gap-y-3' data-testid='ai-chat-intro'>
      <p className='text-sm text-muted-foreground'>{t('aiChat.intro')}</p>
      {isCompactLayout ? (
        <div className='grid gap-2'>{suggestionItems}</div>
      ) : (
        <Suggestions>{suggestionItems}</Suggestions>
      )}
    </div>
  )
}

const renderChatMessageAttachments = ({
  attachments,
}: {
  attachments: AiChatAttachment[]
}) => (
  <Attachments className='mb-2 w-full' variant='inline'>
    {attachments.map((attachment) => (
      <SavedTabsChatAttachmentItem
        attachment={attachment}
        key={getSavedTabsChatAttachmentId(attachment)}
      />
    ))}
  </Attachments>
)

const renderConversationMessageBody = ({
  message,
  platform,
}: {
  message: ChatMessage
  platform: OllamaErrorPlatform
}) =>
  message.ollamaError ? (
    <OllamaErrorNotice
      className='text-sm'
      error={message.ollamaError}
      platform={platform}
    />
  ) : (
    <MessageResponse>{message.content}</MessageResponse>
  )

const getAssistantMessageOptionalProps = (message: ChatMessage) => ({
  ...(message.isStreaming !== undefined
    ? { isStreaming: message.isStreaming }
    : {}),
  ...(message.reasoning !== undefined ? { reasoning: message.reasoning } : {}),
  ...(message.toolTraces !== undefined
    ? { toolTraces: message.toolTraces }
    : {}),
})

const getAiChartOptionalProps = (message: ChatMessage) =>
  message.charts !== undefined ? { charts: message.charts } : {}

const renderChatConversationMessage = ({
  message,
  platform,
  t,
}: {
  message: ChatMessage
  platform: OllamaErrorPlatform
  t: TranslateFn
}) => {
  const messageSources =
    message.role === 'assistant' ? getMessageSources(message.toolTraces) : []
  const messageBody = renderConversationMessageBody({ message, platform })
  const shouldShowStreamingShimmer =
    message.role === 'assistant' &&
    message.isStreaming &&
    message.content.length === 0
  const hasCharts =
    message.role === 'assistant' &&
    Boolean(message.charts && message.charts.length > 0)

  return (
    <Message
      className={cn(hasCharts && 'max-w-full')}
      data-testid='chat-message'
      from={message.role}
    >
      {messageSources.length > 0 ? (
        <Sources
          className='mb-0 rounded-md border border-border/70 bg-background/70 px-3 py-2 text-foreground'
          data-slot='sources'
          data-testid='message-sources'
        >
          <SourcesTrigger
            className='w-full justify-between text-muted-foreground'
            count={messageSources.length}
          >
            <span className='text-[11px] font-medium tracking-wide uppercase'>
              {getSourcesLabel({ count: messageSources.length, t })}
            </span>
            <ChevronDown className='size-4' />
          </SourcesTrigger>
          <SourcesContent className='w-full'>
            {messageSources.map((source) => (
              <Source href={source.url} key={source.url} title={source.title} />
            ))}
          </SourcesContent>
        </Sources>
      ) : null}
      {message.role === 'assistant' ? (
        <AssistantMessageDiagnostics
          {...getAssistantMessageOptionalProps(message)}
        />
      ) : null}
      <MessageContent
        className={cn(
          message.role === 'user'
            ? 'bg-primary text-primary-foreground'
            : 'text-foreground',
          hasCharts && 'w-full overflow-visible',
          'wrap-break-word whitespace-pre-wrap',
        )}
        data-testid='message-content'
      >
        {message.attachments && message.attachments.length > 0
          ? renderChatMessageAttachments({ attachments: message.attachments })
          : null}
        {messageBody}
        {message.role === 'assistant' ? (
          <SavedTabsAssistantArtifacts
            actionScope={message.id}
            {...getAiChartOptionalProps(message)}
            {...getAssistantMessageOptionalProps(message)}
          />
        ) : null}
        {shouldShowStreamingShimmer ? (
          <Shimmer className='text-sm'>{t('aiChat.shimmer')}</Shimmer>
        ) : null}
      </MessageContent>
    </Message>
  )
}

const ChatConversation = ({
  messages,
  platform,
  isConfigured,
  isCompactLayout,
}: {
  messages: ChatMessage[]
  platform: OllamaErrorPlatform
  isConfigured: boolean
  isCompactLayout: boolean
}) => {
  const { t } = useI18n()
  return (
    <Conversation className='min-h-0 flex-1'>
      {messages.length === 0 && !isConfigured ? (
        <ConversationContent
          data-testid='ai-chat-setup-guide-content'
          scrollClassName='overscroll-contain overflow-y-auto'
        >
          <ChatSetupGuide />
        </ConversationContent>
      ) : (
        <>
          <ConversationContent
            className={cn(isCompactLayout && 'gap-5 p-3')}
            scrollClassName='overscroll-contain overflow-y-auto'
          >
            {messages.map((message) => (
              <div key={message.id}>
                {renderChatConversationMessage({ message, platform, t })}
              </div>
            ))}
          </ConversationContent>
          <ConversationScrollButton
            aria-label={t('aiChat.scrollLatest')}
            className='bottom-3'
          />
        </>
      )}
    </Conversation>
  )
}

const ChatPanelError = ({
  message,
  ollamaError,
  platform,
}: {
  message: string
  ollamaError: OllamaErrorDetails | undefined
  platform: OllamaErrorPlatform
}) => {
  if (ollamaError) {
    return (
      <OllamaErrorNotice
        className='shrink-0 text-sm text-destructive'
        error={ollamaError}
        platform={platform}
      />
    )
  }
  return message ? (
    <p className='shrink-0 text-sm wrap-break-word whitespace-pre-line text-destructive'>
      {message}
    </p>
  ) : null
}

const ChatPanelShell = ({
  children,
  layout,
  onResizeStart,
}: Pick<SavedTabsChatPanelProps, 'layout' | 'onResizeStart'> & {
  children: ReactNode
}) => {
  const { t } = useI18n()
  if (layout.mode === 'page') {
    return <div className='flex h-full min-h-0 flex-1'>{children}</div>
  }
  return (
    <div
      className='sticky top-0 z-50 flex h-screen max-w-[calc(100vw-24px)] shrink-0 self-start overflow-hidden overscroll-none'
      data-testid='chat-shell'
    >
      <Button
        aria-label={t('aiChat.resizeAria')}
        className={`relative min-h-0 w-4 shrink-0 cursor-col-resize touch-none self-stretch rounded-none border-0 bg-transparent ${
          layout.isResizing ? 'bg-primary/10' : 'bg-transparent'
        }`}
        onPointerDown={onResizeStart}
        size='unstyled'
        type='button'
        variant='ghost'
      >
        <span
          aria-hidden='true'
          className='absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border/80'
        />
      </Button>
      {children}
    </div>
  )
}

const SavedTabsChatPanel = ({
  activeSystemPromptId,
  chatErrorMessage,
  chatOllamaError,
  historyItems,
  historyVariant,
  input,
  layout,
  messages,
  modelName,
  modelOptions,
  onClose,
  onCopyConversation,
  onDeleteHistoryItem,
  onFetchModels,
  onInputChange,
  onOpenSystemPromptManager,
  onResetConversation,
  onResizeStart,
  onSelectHistoryItem,
  onSelectModel,
  onSelectSuggestion,
  onSelectSystemPrompt,
  onSubmit,
  onToggleHistory,
  platform,
  status,
  title,
  setupErrorMessage,
  setupOllamaError,
  systemPrompts,
}: SavedTabsChatPanelProps) => {
  const { t } = useI18n()
  const handleAttachmentError = useCallback(
    (error: {
      code: 'accept' | 'max_files' | 'max_file_size'
      message: string
    }) => toast.error(getAttachmentInputErrorMessage(error, t)),
    [t],
  )
  const headerPresentation = useMemo(
    () => ({
      isCompactLayout: layout.isCompactLayout,
      showCloseButton: layout.showCloseButton,
    }),
    [layout.isCompactLayout, layout.showCloseButton],
  )
  const headerStatus = useMemo(
    () => ({
      isConversationCopied: status.isConversationCopied,
      isCopyDisabled: status.isCopyDisabled,
    }),
    [status.isConversationCopied, status.isCopyDisabled],
  )
  const headerSystemPrompts = useMemo(
    () => systemPrompts.map(({ id, name }) => ({ id, name })),
    [systemPrompts],
  )
  const composerPresentation = useMemo(
    () => ({ isCompactLayout: layout.isCompactLayout }),
    [layout.isCompactLayout],
  )
  const composerStatus = useMemo(
    () => ({
      isConfigured: status.isConfigured,
      isLoadingModels: status.isLoadingModels,
      isSavingModel: status.isSavingModel,
      isSubmitting: status.isSubmitting,
    }),
    [
      status.isConfigured,
      status.isLoadingModels,
      status.isSavingModel,
      status.isSubmitting,
    ],
  )
  const { cardStyle, isCompactLayout, mode } = layout
  const { isConfigured, isOpen } = status
  if (!isOpen) {
    return null
  }

  const introContent =
    messages.length === 0 && isConfigured
      ? renderChatPromptIntro({ isCompactLayout, onSelectSuggestion, t })
      : null
  const cardClassName =
    mode === 'page'
      ? 'flex h-full min-h-0 flex-1 flex-col rounded-xl border-border shadow-sm'
      : 'flex h-full min-h-0 flex-col rounded-none border-border border-y-0 border-r-0 border-l shadow-sm'

  const card = (
    <Card
      aria-label={
        mode === 'page' ? t('aiChat.pageAria') : t('aiChat.sidebarAria')
      }
      data-sidebar-layout={isCompactLayout ? 'compact' : 'default'}
      className={cardClassName}
      style={cardStyle}
    >
      <SavedTabsChatHeader
        activeSystemPromptId={activeSystemPromptId}
        historyItems={historyItems}
        historyVariant={historyVariant}
        onClose={onClose}
        onCopyConversation={onCopyConversation}
        onOpenSystemPromptManager={onOpenSystemPromptManager}
        onResetConversation={onResetConversation}
        onSelectSystemPrompt={onSelectSystemPrompt}
        presentation={headerPresentation}
        status={headerStatus}
        systemPrompts={headerSystemPrompts}
        title={title}
        {...(onDeleteHistoryItem !== undefined ? { onDeleteHistoryItem } : {})}
        {...(onSelectHistoryItem !== undefined ? { onSelectHistoryItem } : {})}
        {...(onToggleHistory !== undefined ? { onToggleHistory } : {})}
      />
      <CardContent
        className={cn(
          'flex min-h-0 flex-1 flex-col overflow-hidden',
          isCompactLayout ? 'gap-2 p-2' : 'gap-3 p-3',
        )}
      >
        <ChatConversation
          messages={messages}
          platform={platform}
          isConfigured={isConfigured}
          isCompactLayout={isCompactLayout}
        />
        <div
          className='mt-auto flex shrink-0 flex-col gap-y-3'
          data-testid='ai-chat-bottom-dock'
        >
          {introContent}
          <ChatPanelError
            message={chatErrorMessage}
            ollamaError={chatOllamaError}
            platform={platform}
          />
          <SavedTabsChatComposer
            input={input}
            modelOptions={modelOptions}
            onAttachmentError={handleAttachmentError}
            onFetchModels={onFetchModels}
            onInputChange={onInputChange}
            onSelectModel={onSelectModel}
            onSubmit={onSubmit}
            platform={platform}
            presentation={composerPresentation}
            setupErrorMessage={setupErrorMessage}
            status={composerStatus}
            {...(modelName !== undefined ? { modelName } : {})}
            {...(setupOllamaError !== undefined ? { setupOllamaError } : {})}
          />
        </div>
      </CardContent>
    </Card>
  )

  return (
    <ChatPanelShell layout={layout} onResizeStart={onResizeStart}>
      {card}
    </ChatPanelShell>
  )
}

export { SavedTabsChatPanel }
export type { SavedTabsChatPanelProps }
