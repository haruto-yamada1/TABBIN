import { generateText, isStepCount } from 'ai'
import { createOllama } from 'ai-sdk-ollama'

import { getBackgroundSavedTabsDataPlane } from '@/app/composition/backgroundSavedTabsDataPlane'
import { getSavedTabsOrganizationService } from '@/app/composition/savedTabsOrganization'
import { getAiChatToolTitle } from '@/constants/aiChatTools'
import { resolveOllamaBaseUrl } from '@/constants/productionNetworkPolicy'
import type { OllamaBaseUrl } from '@/constants/productionNetworkPolicy'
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
  AiChartAxisFormat,
  AiChartDatum,
  AiChartSeries,
  AiChartSpec,
  AiChartType,
  AiChatAttachment,
  AiSavedUrlRecord,
} from '@/features/ai-chat/types'
import {
  getBrowserUiLocale,
  getMessage,
  resolveLanguage,
} from '@/features/i18n/lib/language'
import type { AppLanguage } from '@/features/i18n/messages'
import { defaultSettings, getUserSettings } from '@/lib/storage/settings'
import type { AiChatToolTrace, OllamaErrorDetails } from '@/types/background'

import { createAiChatTools } from './ai-chat-tools'
import type { AiChatToolCallStart } from './ai-chat-tools'

const HTTP_FORBIDDEN = 403
const MAX_AI_CHAT_STEPS = 5

const aiChartTypeValues = [
  'area',
  'bar',
  'line',
  'pie',
  'radar',
] as const satisfies readonly AiChartType[]
const aiChartTypes: ReadonlySet<string> = new Set(aiChartTypeValues)

const aiChartAxisFormatValues = [
  'count',
  'date',
  'label',
  'percent',
] as const satisfies readonly AiChartAxisFormat[]
const aiChartAxisFormats: ReadonlySet<string> = new Set(aiChartAxisFormatValues)

const isRecordLike = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const parseRecord = (v: unknown): Record<string, unknown> => {
  if (!isRecordLike(v)) {
    return {}
  }
  const result: Record<string, unknown> = {}
  for (const key of Object.keys(v)) {
    result[key] = structuredClone(Reflect.get(v, key))
  }
  return result
}

type OllamaModelOption = {
  name: string
  label: string
  modifiedAt?: string
}

type AiChatHistoryMessage = {
  role: 'user' | 'assistant'
  content: string
  attachments?: AiChatAttachment[]
}

type AiChatRequest = {
  prompt: string
  history: AiChatHistoryMessage[]
  attachments?: AiChatAttachment[]
}

type AiChatResult = {
  answer: string
  charts: AiChartSpec[]
  recordCount: number
  reasoning: string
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

const isForbiddenError = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error)
  return message.includes('403') && message.toLowerCase().includes('forbidden')
}

const isConnectionError = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error)
  const normalizedMessage = message.toLowerCase()

  return (
    normalizedMessage.includes('failed to fetch') ||
    normalizedMessage.includes('fetch failed') ||
    normalizedMessage.includes('econnrefused')
  )
}

const createUserMessageContent = (
  content: string,
  attachments: AiChatAttachment[] = [],
  language: AppLanguage = 'ja',
) => {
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

const getStringValue = (
  record: Record<string, unknown>,
  key: string,
): string | undefined => {
  const value = record[key]
  return typeof value === 'string' ? value : undefined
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
type GenerateTextToolCallLike = {
  input: unknown
  toolCallId: string
  toolName: string
}

type GenerateTextToolResultLike = {
  output?: unknown
  toolCallId: string
}

type GenerateTextResultLike = {
  steps?: {
    toolCalls?: GenerateTextToolCallLike[]
    toolResults?: GenerateTextToolResultLike[]
  }[]
  toolCalls?: GenerateTextToolCallLike[]
  toolResults?: GenerateTextToolResultLike[]
}

const getAllToolCalls = (
  result: GenerateTextResultLike,
): GenerateTextToolCallLike[] => {
  const mergedToolCalls = [
    ...(result.steps ?? []).flatMap((step) => step.toolCalls ?? []),
    ...(result.toolCalls ?? []),
  ]
  const seen = new Set<string>()

  return mergedToolCalls.filter((toolCall) => {
    if (seen.has(toolCall.toolCallId)) {
      return false
    }

    seen.add(toolCall.toolCallId)
    return true
  })
}

const getAllToolResults = (
  result: GenerateTextResultLike,
): GenerateTextToolResultLike[] => {
  const mergedToolResults = [
    ...(result.steps ?? []).flatMap((step) => step.toolResults ?? []),
    ...(result.toolResults ?? []),
  ]
  const seen = new Set<string>()

  return mergedToolResults.filter((toolResult) => {
    if (seen.has(toolResult.toolCallId)) {
      return false
    }

    seen.add(toolResult.toolCallId)
    return true
  })
}

const createToolTracesFromParts = ({
  language,
  toolCalls,
  toolResults,
}: {
  language: AppLanguage
  toolCalls?: GenerateTextToolCallLike[]
  toolResults?: GenerateTextToolResultLike[]
}): AiChatToolTrace[] => {
  const safeToolCalls = toolCalls ?? []
  const safeToolResults = toolResults ?? []
  const toolResultsById = new Map(
    safeToolResults.map((toolResult) => [toolResult.toolCallId, toolResult]),
  )

  return safeToolCalls.map((toolCall) => {
    const toolResult = toolResultsById.get(toolCall.toolCallId)

    return {
      errorText: undefined,
      input: toolCall.input,
      output: toolResult?.output,
      state: toolResult ? 'output-available' : 'input-available',
      title: getToolTitle(language, toolCall.toolName),
      toolCallId: toolCall.toolCallId,
      toolName: toolCall.toolName,
      type: 'dynamic-tool',
    }
  })
}

const createToolTraces = (
  result: GenerateTextResultLike,
  language: AppLanguage,
): AiChatToolTrace[] =>
  createToolTracesFromParts({
    language,
    toolCalls: getAllToolCalls(result),
    toolResults: getAllToolResults(result),
  })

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
  toolTrace: AiChatToolTrace,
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
  toolTraces: AiChatToolTrace[]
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

const mergeToolTraces = (
  currentToolTraces: AiChatToolTrace[],
  nextToolTraces: AiChatToolTrace[],
): AiChatToolTrace[] => {
  const mergedToolTraces = [...currentToolTraces]
  const indexByToolCallId = new Map(
    mergedToolTraces.map((toolTrace, index) => [toolTrace.toolCallId, index]),
  )

  for (const nextToolTrace of nextToolTraces) {
    const existingIndex = indexByToolCallId.get(nextToolTrace.toolCallId) ?? -1

    if (existingIndex === -1) {
      indexByToolCallId.set(nextToolTrace.toolCallId, mergedToolTraces.length)
      mergedToolTraces.push(nextToolTrace)
      continue
    }

    mergedToolTraces[existingIndex] = nextToolTrace
  }

  return mergedToolTraces
}

const isAiChartType = (value: unknown): value is AiChartType =>
  typeof value === 'string' && aiChartTypes.has(value)

const isAiChartAxisFormat = (value: unknown): value is AiChartAxisFormat =>
  typeof value === 'string' && aiChartAxisFormats.has(value)

const isChartDatum = (value: unknown): value is AiChartDatum => {
  if (!isRecordLike(value)) {
    return false
  }
  return Object.values(value).every(
    (item) =>
      typeof item === 'number' || typeof item === 'string' || item === null,
  )
}

const isChartSeries = (value: unknown): value is AiChartSeries => {
  if (!isRecordLike(value)) {
    return false
  }
  return (
    typeof Reflect.get(value, 'colorToken') === 'string' &&
    typeof Reflect.get(value, 'dataKey') === 'string' &&
    typeof Reflect.get(value, 'label') === 'string'
  )
}

const hasOptionalStringProperty = (
  value: Record<string, unknown>,
  key: string,
): boolean => {
  const item: unknown = Reflect.get(value, key)
  return item === undefined || typeof item === 'string'
}

const hasOptionalBooleanProperty = (
  value: Record<string, unknown>,
  key: string,
): boolean => {
  const item: unknown = Reflect.get(value, key)
  return item === undefined || typeof item === 'boolean'
}

const hasValidOptionalChartProperties = (
  value: Record<string, unknown>,
): boolean => {
  const valueFormat: unknown = Reflect.get(value, 'valueFormat')

  return (
    hasOptionalStringProperty(value, 'categoryKey') &&
    hasOptionalStringProperty(value, 'description') &&
    hasOptionalStringProperty(value, 'emptyMessage') &&
    hasOptionalBooleanProperty(value, 'showLegend') &&
    hasOptionalBooleanProperty(value, 'stacked') &&
    (valueFormat === undefined || isAiChartAxisFormat(valueFormat)) &&
    hasOptionalStringProperty(value, 'xKey')
  )
}

const isChartSpec = (value: unknown): value is AiChartSpec => {
  if (!isRecordLike(value)) {
    return false
  }

  const title: unknown = Reflect.get(value, 'title')
  const type: unknown = Reflect.get(value, 'type')
  const data: unknown = Reflect.get(value, 'data')
  const series: unknown = Reflect.get(value, 'series')

  return (
    typeof title === 'string' &&
    isAiChartType(type) &&
    Array.isArray(data) &&
    data.every(isChartDatum) &&
    Array.isArray(series) &&
    series.every(isChartSeries) &&
    hasValidOptionalChartProperties(value)
  )
}

const getChartSpecsFromOutput = (output: unknown): AiChartSpec[] => {
  if (!isRecordLike(output)) {
    return []
  }

  const chartSpecs: unknown = Reflect.get(output, 'chartSpecs')
  if (!Array.isArray(chartSpecs)) {
    return []
  }

  return chartSpecs.filter(isChartSpec)
}

const getChartsFromToolTraces = (
  toolTraces: AiChatToolTrace[],
): AiChartSpec[] =>
  toolTraces.flatMap((toolTrace) => getChartSpecsFromOutput(toolTrace.output))

const CHART_REQUEST_PATTERN =
  /円グラフ|棒グラフ|線グラフ|レーダー|グラフ|チャート|割合|比率|構成|ジャンル|カテゴリ|傾向/u

const shouldFallbackToInterestCharts = (prompt: string): boolean =>
  CHART_REQUEST_PATTERN.test(prompt)

const listLocalOllamaModels = async (
  fetchImpl: typeof fetch = fetch,
): Promise<OllamaModelOption[]> => {
  const settings = await getNormalizedAiChatSettings()
  const baseUrl = resolveOllamaBaseUrl(settings.ollamaBaseUrl)
  const language = resolveLanguage(
    settings.language ?? 'system',
    getAiChatUiLocale(),
  )
  let response: Response

  try {
    response = await fetchImpl(`${baseUrl}/api/tags`, {
      method: 'GET',
    })
  } catch (error) {
    if (isConnectionError(error)) {
      throw createOllamaConnectionError(language, baseUrl)
    }
    throw error
  }

  if (response.status === HTTP_FORBIDDEN) {
    throw createOllamaForbiddenError(language, baseUrl)
  }

  if (!response.ok) {
    throw new Error('Failed to fetch Ollama models')
  }

  const payload = parseRecord(await response.json())
  const models = Array.isArray(payload.models) ? payload.models : []

  return models.flatMap((model) => {
    if (!model || typeof model !== 'object') {
      return []
    }

    const modelRecord = parseRecord(model)
    const name = getStringValue(modelRecord, 'name')
    if (!name) {
      return []
    }

    const modifiedAt = getStringValue(modelRecord, 'modified_at')
    const details =
      modelRecord.details && typeof modelRecord.details === 'object'
        ? parseRecord(modelRecord.details)
        : null
    const parameterSize = details
      ? getStringValue(details, 'parameter_size')
      : undefined

    return [
      {
        label: parameterSize ? `${name} (${parameterSize})` : name,
        name,
        ...(modifiedAt !== undefined ? { modifiedAt } : {}),
      },
    ]
  })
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

  const dataPlane = getBackgroundSavedTabsDataPlane()
  const [insightRecords, analyticsRecords, organizationCatalog] =
    await Promise.all([
      dataPlane.readInsightRecords(),
      dataPlane.readAnalyticsRecords(),
      getSavedTabsOrganizationService().readCatalog(),
    ])
  const records: AiSavedUrlRecord[] = [...insightRecords]

  const ollama = createOllama({
    baseURL: baseUrl,
  })

  let streamedToolTraces: AiChatToolTrace[] = []

  // ツール呼び出しの開始時に実行中トレースを Panel へ届ける。
  // generateText の onStepEnd はステップ完了時にしか呼ばれないため、
  // これがないと実行中の進捗表示が実運用で現れない。
  const emitToolCallStarted = (toolCall: AiChatToolCallStart): void => {
    const startedTrace: AiChatToolTrace = {
      errorText: undefined,
      input: toolCall.input,
      output: undefined,
      state: 'input-available',
      title: getToolTitle(language, toolCall.toolName),
      toolCallId: toolCall.toolCallId,
      toolName: toolCall.toolName,
      type: 'dynamic-tool',
    }
    streamedToolTraces = mergeToolTraces(streamedToolTraces, [startedTrace])
    options.onStepUpdate?.({
      reasoning: createReasoningSummary({
        language,
        prompt,
        recordCount: records.length,
        toolTraces: streamedToolTraces,
      }),
      toolTraces: streamedToolTraces,
    })
  }

  const tools = createAiChatTools(
    records,
    language,
    analyticsRecords,
    organizationCatalog,
    emitToolCallStarted,
  )

  const result = await (async () => {
    try {
      return await generateText({
        ...(options.signal !== undefined
          ? { abortSignal: options.signal }
          : {}),
        messages: [
          ...history.map((message) =>
            message.role === 'user'
              ? {
                  role: 'user' as const,
                  content: createUserMessageContent(
                    message.content,
                    message.attachments,
                    language,
                  ),
                }
              : {
                  role: message.role,
                  content: message.content,
                },
          ),
          {
            role: 'user' as const,
            content: createUserMessageContent(prompt, attachments, language),
          },
        ],
        model: ollama(ollamaModel),
        onStepEnd: (stepResult) => {
          const stepToolTraces = createToolTracesFromParts({
            language,
            toolCalls: stepResult.toolCalls,
            toolResults: stepResult.toolResults,
          })

          streamedToolTraces = mergeToolTraces(
            streamedToolTraces,
            stepToolTraces,
          )

          options.onStepUpdate?.({
            reasoning: createReasoningSummary({
              language,
              prompt,
              recordCount: records.length,
              toolTraces: streamedToolTraces,
            }),
            toolTraces: streamedToolTraces,
          })
        },
        instructions: buildFinalSystemPrompt({
          language,
          savedUrlContext: buildSavedUrlContextSummary(records, language),
          template: activeSystemPrompt.template,
        }),
        stopWhen: isStepCount(MAX_AI_CHAT_STEPS),
        tools,
      })
    } catch (error) {
      if (isForbiddenError(error)) {
        throw createOllamaForbiddenError(language, baseUrl)
      }
      if (isConnectionError(error)) {
        throw createOllamaConnectionError(language, baseUrl)
      }
      throw error
    }
  })()

  const toolTraces = mergeToolTraces(
    streamedToolTraces,
    createToolTraces(result, language),
  )
  const toolCharts = getChartsFromToolTraces(toolTraces)
  const fallbackCharts =
    toolCharts.length === 0 && shouldFallbackToInterestCharts(prompt)
      ? inferUserInterests(records, language).chartSpecs
      : []

  return {
    answer: result.text,
    charts: toolCharts.length > 0 ? toolCharts : fallbackCharts,
    reasoning: createReasoningSummary({
      language,
      prompt,
      recordCount: records.length,
      toolTraces,
    }),
    recordCount: records.length,
    toolTraces,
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
