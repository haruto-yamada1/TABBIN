import { createAiChatLlmProvider } from '@/app/composition/aiChatProvider'
import { getBackgroundSavedTabsDataPlane } from '@/app/composition/backgroundSavedTabsDataPlane'
import type { SavedTabsAnalyticsRecord } from '@/app/composition/backgroundSavedTabsDataPlaneTypes'
import { getSavedTabsOrganizationService } from '@/app/composition/savedTabsOrganization'
import { resolveOllamaBaseUrl } from '@/constants/productionNetworkPolicy'
import type { OllamaBaseUrl } from '@/constants/productionNetworkPolicy'
import {
  AiChatProviderError,
  createRunAiChatService,
} from '@/contexts/ai-chat/public-api'
import type {
  AiChatToolTraceLike,
  LlmModelOption,
  LlmProviderMessage,
  LlmProviderMessagePart,
  SavedUrlReadPort,
} from '@/contexts/ai-chat/public-api'
import type { UserSettings } from '@/contexts/settings/public-api'
import { buildTextAttachmentContext } from '@/features/ai-chat/lib/attachments'
import { inferUserInterests } from '@/features/ai-chat/lib/inferInterests'
import {
  buildFinalSystemPrompt,
  getActiveAiSystemPrompt,
  normalizeAiSystemPromptSettings,
} from '@/features/ai-chat/lib/systemPromptPresets'
import { buildSavedUrlContextSummary } from '@/features/ai-chat/lib/untrustedSavedUrlData'
import type {
  AiChartSpec,
  AiChatAttachment,
  AiSavedUrlRecord,
} from '@/features/ai-chat/types'
import { getAiChatToolTitle } from '@/features/i18n/lib/aiChatTools'
import {
  getBrowserUiLocale,
  getMessage,
  resolveLanguage,
} from '@/features/i18n/lib/language'
import type { AppLanguage } from '@/features/i18n/messages'
import { defaultSettings, getUserSettings } from '@/lib/storage/settings'
import type { AiChatToolTrace, OllamaErrorDetails } from '@/types/background'

import { createAiChatTools } from './ai-chat-tools'

type OllamaModelOption = LlmModelOption

type AiChatHistoryMessage = {
  attachments?: AiChatAttachment[]
  content: string
  role: 'user' | 'assistant'
}

type AiChatRequest = {
  attachments?: AiChatAttachment[]
  history: AiChatHistoryMessage[]
  prompt: string
}

type AiChatResult = {
  answer: string
  charts: AiChartSpec[]
  reasoning: string
  recordCount: number
  toolTraces: AiChatToolTrace[]
}

type AiChatStepUpdate = {
  charts?: AiChartSpec[]
  reasoning: string
  toolTraces: AiChatToolTrace[]
}

type RunAiChatRequestOptions = {
  onStepUpdate?: (update: AiChatStepUpdate) => void
  signal?: AbortSignal
}

const getAiChatUiLocale = () => getBrowserUiLocale('ja')
const normalizeLoadedAiChatSettings = (settings: UserSettings | undefined) =>
  normalizeAiSystemPromptSettings(settings ?? defaultSettings)
const getNormalizedAiChatSettings = async () =>
  normalizeLoadedAiChatSettings(await getUserSettings())

const OLLAMA_DOWNLOAD_URL = 'https://ollama.com/download'
const OLLAMA_FAQ_URL =
  'https://docs.ollama.com/faq#how-do-i-configure-ollama-server'

type OllamaStructuredError = Error & {
  ollamaError: OllamaErrorDetails
}

const getExtensionOrigin = (): string | null => {
  try {
    const extensionUrl = chrome.runtime.getURL('')
    if (extensionUrl) {
      const parsedUrl = new URL(extensionUrl)
      if (parsedUrl.protocol && parsedUrl.host) {
        return `${parsedUrl.protocol}//${parsedUrl.host}`
      }
    }
  } catch {
    // Fallback to runtime.id
  }

  const extensionId = chrome.runtime.id
  return extensionId ? `chrome-extension://${extensionId}` : null
}

const getConfiguredOllamaOrigin = (): string => {
  const extensionOrigin = getExtensionOrigin()

  return extensionOrigin ?? 'chrome-extension://*'
}

const createBaseOllamaErrorDetails = (
  baseUrl: OllamaBaseUrl,
): Pick<
  OllamaErrorDetails,
  'baseUrl' | 'downloadUrl' | 'faqUrl' | 'tagsUrl'
> => ({
  baseUrl,
  downloadUrl: OLLAMA_DOWNLOAD_URL,
  faqUrl: OLLAMA_FAQ_URL,
  tagsUrl: `${baseUrl}/api/tags`,
})

const createOllamaSetupInstructions = (
  language: AppLanguage,
  baseUrl: OllamaBaseUrl,
): string =>
  (() => {
    const configuredOrigin = getConfiguredOllamaOrigin()
    const tagsUrl = `${baseUrl}/api/tags`

    return [
      `${getMessage(language, 'aiChat.ollama.connectionUrl')}${baseUrl}`,
      `${getMessage(language, 'aiChat.ollama.tagsUrl')}${tagsUrl}`,
      `${getMessage(language, 'aiChat.ollama.checkCommand')} curl ${tagsUrl}`,
      getMessage(language, 'background.aiChat.ollama.macTitle'),
      getMessage(language, 'aiChat.ollama.mac.step1'),
      getMessage(language, 'aiChat.ollama.mac.step2'),
      `launchctl setenv OLLAMA_ORIGINS "${configuredOrigin}"`,
      getMessage(language, 'aiChat.ollama.mac.step3'),
      getMessage(language, 'aiChat.ollama.mac.step4'),
      getMessage(language, 'aiChat.ollama.mac.step5'),
      `${getMessage(language, 'aiChat.ollama.faq')} ${OLLAMA_FAQ_URL}`,
    ].join('\n')
  })()

const createOllamaForbiddenErrorMessage = (
  language: AppLanguage,
  baseUrl: OllamaBaseUrl,
): string => {
  const allowedOrigins = getConfiguredOllamaOrigin()

  return [
    getMessage(language, 'aiChat.ollama.forbiddenError'),
    getMessage(
      language,
      'background.aiChat.ollama.setOriginsValue',
      undefined,
      {
        value: allowedOrigins,
      },
    ),
    createOllamaSetupInstructions(language, baseUrl),
  ].join('\n')
}

const createOllamaConnectionErrorMessage = (
  language: AppLanguage,
  baseUrl: OllamaBaseUrl,
): string =>
  [
    getMessage(language, 'aiChat.ollama.connectionError'),
    `${getMessage(language, 'aiChat.ollama.downloadUrl')} ${OLLAMA_DOWNLOAD_URL}`,
    createOllamaSetupInstructions(language, baseUrl),
  ].join('\n')

const createOllamaError = (
  message: string,
  ollamaError: OllamaErrorDetails,
): OllamaStructuredError =>
  Object.assign(new Error(message), {
    ollamaError,
  })

const createOllamaForbiddenError = (
  language: AppLanguage,
  baseUrl: OllamaBaseUrl,
): OllamaStructuredError =>
  createOllamaError(createOllamaForbiddenErrorMessage(language, baseUrl), {
    ...createBaseOllamaErrorDetails(baseUrl),
    allowedOrigins: getConfiguredOllamaOrigin(),
    kind: 'forbidden',
  })

const createOllamaConnectionError = (
  language: AppLanguage,
  baseUrl: OllamaBaseUrl,
): OllamaStructuredError =>
  createOllamaError(createOllamaConnectionErrorMessage(language, baseUrl), {
    ...createBaseOllamaErrorDetails(baseUrl),
    allowedOrigins: getConfiguredOllamaOrigin(),
    kind: 'notInstalledOrNotRunning',
  })

const createUserMessageContent = (
  content: string,
  attachments: AiChatAttachment[] = [],
  language: AppLanguage = 'ja',
): string | LlmProviderMessagePart[] => {
  if (attachments.length === 0) {
    return content
  }

  const textAttachmentContext = buildTextAttachmentContext(
    attachments,
    language,
  )
  const text = [content, textAttachmentContext].filter(Boolean).join('\n\n')
  const imageAttachments = attachments.filter(
    (attachment) => attachment.kind === 'image',
  )

  return [
    {
      text,
      type: 'text' as const,
    },
    ...imageAttachments.map((attachment) => ({
      data: attachment.content,
      mediaType: attachment.mediaType,
      type: 'file' as const,
    })),
  ]
}

const getToolTitle = (language: AppLanguage, toolName: string): string =>
  getAiChatToolTitle(language, toolName)

const getToolResultCount = (output: unknown): number | null => {
  if (Array.isArray(output)) {
    return output.length
  }

  if (output && typeof output === 'object') {
    const items: unknown = Reflect.get(output, 'items')
    if (Array.isArray(items)) {
      return items.length
    }
  }

  return null
}

const getPaginatedToolTotalCount = (output: unknown): number | null => {
  if (!output || typeof output !== 'object') {
    return null
  }

  const totalItems: unknown = Reflect.get(output, 'totalItems')
  return typeof totalItems === 'number' ? totalItems : null
}

const getToolListSeparator = (language: AppLanguage) =>
  language === 'en' ? ', ' : '、'
const summarizePromptIntent = (
  prompt: string,
  language: AppLanguage,
): string => {
  if (/どんな|一覧|何が|何の/i.test(prompt)) {
    return getMessage(language, 'background.aiChat.intent.list')
  }
  if (/好き|興味|傾向/i.test(prompt)) {
    return getMessage(language, 'background.aiChat.intent.interests')
  }
  if (/月|追加|いつ/i.test(prompt)) {
    return getMessage(language, 'background.aiChat.intent.time')
  }
  return getMessage(language, 'background.aiChat.intent.search')
}

const summarizeToolTrace = (
  toolTrace: AiChatToolTraceLike,
  language: AppLanguage,
): string => {
  const resultCount = getToolResultCount(toolTrace.output)
  const totalItems = getPaginatedToolTotalCount(toolTrace.output)

  if (resultCount !== null) {
    return totalItems !== null && totalItems !== resultCount
      ? getMessage(
          language,
          'background.aiChat.toolSummary.fetchedWithTotal',
          undefined,
          {
            count: String(resultCount),
            total: String(totalItems),
          },
        )
      : getMessage(
          language,
          'background.aiChat.toolSummary.fetchedCount',
          undefined,
          {
            count: String(resultCount),
          },
        )
  }
  if (toolTrace.output) {
    return getMessage(language, 'background.aiChat.toolSummary.resultRetrieved')
  }
  return getMessage(language, 'background.aiChat.toolSummary.callReviewed')
}

const createReasoningSummary = ({
  language,
  prompt,
  recordCount,
  toolTraces,
}: {
  language: AppLanguage
  prompt: string
  recordCount: number
  toolTraces: AiChatToolTraceLike[]
}): string =>
  [
    `- ${getMessage(language, 'background.aiChat.reasoning.intentLabel')} ${summarizePromptIntent(prompt, language)}`,
    `- ${getMessage(language, 'background.aiChat.reasoning.referenceLabel')} ${getMessage(
      language,
      'background.aiChat.savedTabsCount',
      undefined,
      {
        count: String(recordCount),
      },
    )}`,
    `- ${getMessage(language, 'background.aiChat.reasoning.toolsLabel')} ${
      toolTraces.length > 0
        ? toolTraces
            .map((toolTrace) => toolTrace.title)
            .join(getToolListSeparator(language))
        : getMessage(language, 'background.aiChat.none')
    }`,
    `- ${getMessage(language, 'background.aiChat.reasoning.policyLabel')} ${
      toolTraces.length > 0
        ? getMessage(language, 'background.aiChat.reasoning.policyWithTools')
        : getMessage(language, 'background.aiChat.reasoning.policyWithoutTools')
    }`,
    ...toolTraces.map(
      (toolTrace) =>
        `- ${toolTrace.title}: ${summarizeToolTrace(toolTrace, language)}`,
    ),
  ].join('\n')

/** 分類済み Provider エラーを、従来の構造化 Ollama エラーへ変換する。 */
const throwMappedProviderError = (
  error: unknown,
  language: AppLanguage,
  baseUrl: OllamaBaseUrl,
): never => {
  if (error instanceof AiChatProviderError) {
    if (error.kind === 'forbidden') {
      throw createOllamaForbiddenError(language, baseUrl)
    }
    if (error.kind === 'connection') {
      throw createOllamaConnectionError(language, baseUrl)
    }
    throw error.cause
  }
  throw error
}

const listLocalOllamaModels = async (
  fetchImpl: typeof fetch = fetch,
): Promise<OllamaModelOption[]> => {
  const settings = await getNormalizedAiChatSettings()
  const baseUrl = resolveOllamaBaseUrl(settings.ollamaBaseUrl)
  const language = resolveLanguage(
    settings.language ?? 'system',
    getAiChatUiLocale(),
  )
  const provider = createAiChatLlmProvider({ baseUrl, fetchImpl })

  try {
    return await provider.listModels()
  } catch (error) {
    return throwMappedProviderError(error, language, baseUrl)
  }
}

const runAiChatRequest = async (
  { attachments = [], history, prompt }: AiChatRequest,
  options: RunAiChatRequestOptions = {},
): Promise<AiChatResult> => {
  const settings = await getNormalizedAiChatSettings()
  const activeSystemPrompt = getActiveAiSystemPrompt(settings)
  const language = resolveLanguage(
    settings.language ?? 'system',
    getAiChatUiLocale(),
  )

  if (!settings.ollamaModel) {
    throw new Error('Ollama model is not configured')
  }
  const { ollamaModel } = settings
  const baseUrl = resolveOllamaBaseUrl(settings.ollamaBaseUrl)

  // Saved Tabs へは読み取り専用 Port 経由でのみアクセスする。
  const dataPlane = getBackgroundSavedTabsDataPlane()
  const organizationService = getSavedTabsOrganizationService()
  type OrganizationCatalog = Awaited<
    ReturnType<typeof organizationService.readCatalog>
  >
  const savedUrlReadPort: SavedUrlReadPort<
    SavedTabsAnalyticsRecord,
    OrganizationCatalog
  > = {
    readAnalyticsRecords: async () => dataPlane.readAnalyticsRecords(),
    readInsightRecords: async () => dataPlane.readInsightRecords(),
    readOrganizationCatalog: async () => organizationService.readCatalog(),
  }
  const [insightRecords, analyticsRecords, organizationCatalog] =
    await Promise.all([
      savedUrlReadPort.readInsightRecords(),
      savedUrlReadPort.readAnalyticsRecords(),
      savedUrlReadPort.readOrganizationCatalog(),
    ])
  const records: AiSavedUrlRecord[] = [...insightRecords]

  const provider = createAiChatLlmProvider({ baseUrl })
  const service = createRunAiChatService({
    createEmptyAnswerNotice: ({ maxSteps, reason }) =>
      getMessage(
        language,
        reason === 'step-limit'
          ? 'background.aiChat.emptyAnswer.stepLimit'
          : 'background.aiChat.emptyAnswer.noText',
        undefined,
        { count: String(maxSteps) },
      ),
    createReasoning: ({ prompt: reasonPrompt, recordCount, toolTraces }) =>
      createReasoningSummary({
        language,
        prompt: reasonPrompt,
        recordCount,
        toolTraces,
      }),
    inferFallbackCharts: (fallbackRecords) =>
      inferUserInterests([...fallbackRecords], language).chartSpecs,
    provider,
    resolveToolTitle: (toolName) => getToolTitle(language, toolName),
  })

  const messages: LlmProviderMessage[] = [
    ...history.map((message): LlmProviderMessage =>
      message.role === 'user'
        ? {
            content: createUserMessageContent(
              message.content,
              message.attachments,
              language,
            ),
            role: 'user',
          }
        : {
            content: message.content,
            role: message.role,
          },
    ),
    {
      content: createUserMessageContent(prompt, attachments, language),
      role: 'user',
    },
  ]

  try {
    const result = await service.run({
      createTools: (onToolCallStart) =>
        createAiChatTools(
          records,
          language,
          analyticsRecords,
          organizationCatalog,
          onToolCallStart,
        ),
      instructions: buildFinalSystemPrompt({
        language,
        savedUrlContext: buildSavedUrlContextSummary(records, language),
        template: activeSystemPrompt.template,
      }),
      messages,
      model: ollamaModel,
      ...(options.onStepUpdate !== undefined
        ? {
            onStepUpdate: (update: {
              reasoning: string
              toolTraces: AiChatToolTraceLike[]
            }) =>
              options.onStepUpdate?.({
                reasoning: update.reasoning,
                toolTraces: update.toolTraces,
              }),
          }
        : {}),
      prompt,
      records,
      ...(options.signal !== undefined ? { signal: options.signal } : {}),
    })

    return {
      answer: result.answer,
      charts: result.charts,
      reasoning: result.reasoning,
      recordCount: result.recordCount,
      toolTraces: result.toolTraces,
    }
  } catch (error) {
    return throwMappedProviderError(error, language, baseUrl)
  }
}

export type {
  AiChatHistoryMessage,
  AiChatRequest,
  AiChatResult,
  OllamaModelOption,
}
export {
  getAiChatUiLocale,
  getToolListSeparator,
  listLocalOllamaModels,
  runAiChatRequest,
}
