import type { RuntimeLogger } from '@/contexts/extension-runtime/application/ports/RuntimeLoggerPort'
import type { RuntimeStreamPort } from '@/contexts/extension-runtime/application/ports/RuntimePorts'
/**
 * AI Chat 用途の message / stream port handler。
 * Ollama の構造化エラー抽出と応答への error mapping だけを担当し、
 * 実行本体は注入された関数へ委ねる。stream は切断で AbortController を
 * 止める既存契約を維持し、応答を待つ間は keepalive を送り続ける。
 */
import type {
  AiChatAttachment,
  AiChatResponse,
  AiChatStreamClientMessage,
  AiChatStreamErrorMessage,
  AiChatStreamKeepAliveMessage,
  AiChatToolTrace,
  AiChartSpec,
  OllamaErrorDetails,
  OllamaModelListResponse,
} from '@/types/background'
import { aiChatStreamRunMessageSchema } from '@/types/background'

/** Chrome が service worker を止める30秒より短い、keepalive の送信間隔。 */
const KEEP_ALIVE_INTERVAL_MS = 20_000

/** AI Chat 実行へ渡す正規化済み入力。 */
export type AiChatRequestInput = {
  readonly attachments?: AiChatAttachment[] | undefined
  readonly history: readonly {
    readonly attachments?: AiChatAttachment[] | undefined
    readonly content: string
    readonly role: 'user' | 'assistant'
  }[]
  readonly prompt: string
}

/** AI Chat 実行の結果 DTO。 */
export type AiChatRunResult = {
  readonly answer: string
  readonly charts: AiChartSpec[]
  readonly reasoning: string
  readonly recordCount: number
  readonly toolTraces: AiChatToolTrace[]
}

/** AI Chat handler の依存。 */
export type AiChatMessageHandlerDeps = {
  readonly listLocalOllamaModels: () => Promise<
    readonly {
      readonly label: string
      readonly modifiedAt?: string
      readonly name: string
    }[]
  >
  readonly logger: RuntimeLogger
  readonly runAiChatRequest: (
    input: AiChatRequestInput,
    options?: {
      readonly onStepUpdate?: (stepUpdate: {
        readonly reasoning: string
        readonly toolTraces: AiChatToolTrace[]
      }) => void
      readonly signal?: AbortSignal
    },
  ) => Promise<AiChatRunResult>
}

/** AI Chat 用途の handler 集合。 */
export type AiChatMessageHandlers = {
  readonly handleStreamPortMessage: (
    port: RuntimeStreamPort,
    message: unknown,
  ) => void
  readonly listOllamaModels: (
    sendResponse: (response: OllamaModelListResponse) => void,
  ) => void
  readonly runAiChat: (
    message: AiChatRequestInput,
    sendResponse: (response: AiChatResponse) => void,
  ) => void
}

const isOllamaErrorDetails = (value: unknown): value is OllamaErrorDetails => {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  return (
    (Reflect.get(value, 'kind') === 'forbidden' ||
      Reflect.get(value, 'kind') === 'notInstalledOrNotRunning') &&
    typeof Reflect.get(value, 'faqUrl') === 'string' &&
    typeof Reflect.get(value, 'downloadUrl') === 'string' &&
    typeof Reflect.get(value, 'baseUrl') === 'string' &&
    typeof Reflect.get(value, 'tagsUrl') === 'string'
  )
}

const getOllamaErrorDetails = (
  error: unknown,
): OllamaErrorDetails | undefined => {
  if (!(error instanceof Error)) {
    return undefined
  }
  const maybeOllamaError: unknown = Reflect.get(error, 'ollamaError')
  return isOllamaErrorDetails(maybeOllamaError) ? maybeOllamaError : undefined
}

const isAiChatStreamRunMessage = (
  message: unknown,
): message is AiChatStreamClientMessage =>
  typeof message === 'object' &&
  message !== null &&
  Reflect.get(message, 'type') === 'run'

/** AI Chat 入力を実行関数の入力形へ正規化する。 */
export const normalizeAiChatRequest = (
  message: AiChatRequestInput,
): AiChatRequestInput => ({
  prompt: message.prompt,
  history: message.history.map((historyItem) => ({
    role: historyItem.role,
    content: historyItem.content,
    ...(historyItem.attachments !== undefined
      ? { attachments: historyItem.attachments }
      : {}),
  })),
  ...(message.attachments !== undefined
    ? { attachments: message.attachments }
    : {}),
})

/** AI Chat handler を依存注入で生成する。 */
export const createAiChatMessageHandlers = (
  deps: AiChatMessageHandlerDeps,
): AiChatMessageHandlers => ({
  handleStreamPortMessage: (port, message) => {
    if (!isAiChatStreamRunMessage(message)) {
      return
    }
    // 正規化は history の走査で例外になり得るため、必須フィールドを
    // 先に検証し、不正入力は error 応答で返す（例外を漏らさない）。
    const parsed = aiChatStreamRunMessageSchema.safeParse(message)
    if (!parsed.success) {
      const errorMessage: AiChatStreamErrorMessage = {
        error: 'Invalid ai-chat stream run message',
        type: 'error',
      }
      port.postMessage(errorMessage)
      return
    }
    const controller = new AbortController()
    const keepAliveMessage: AiChatStreamKeepAliveMessage = { type: 'keepalive' }
    const keepAliveTimer = setInterval(() => {
      port.postMessage(keepAliveMessage)
    }, KEEP_ALIVE_INTERVAL_MS)
    port.onDisconnect.addListener(() => {
      clearInterval(keepAliveTimer)
      controller.abort()
    })
    deps
      .runAiChatRequest(normalizeAiChatRequest(parsed.data), {
        onStepUpdate: (stepUpdate) => {
          if (controller.signal.aborted) {
            return
          }
          port.postMessage({
            reasoning: stepUpdate.reasoning,
            toolTraces: stepUpdate.toolTraces,
            type: 'step',
          })
        },
        signal: controller.signal,
      })
      .then((result) => {
        clearInterval(keepAliveTimer)
        if (controller.signal.aborted) {
          return
        }
        port.postMessage({
          answer: result.answer,
          charts: result.charts,
          reasoning: result.reasoning,
          recordCount: result.recordCount,
          toolTraces: result.toolTraces,
          type: 'complete',
        })
      })
      .catch((error: unknown) => {
        clearInterval(keepAliveTimer)
        if (controller.signal.aborted) {
          return
        }
        const ollamaError = getOllamaErrorDetails(error)
        const errorMessage: AiChatStreamErrorMessage = {
          error: error instanceof Error ? error.message : String(error),
          type: 'error',
          ...(ollamaError !== undefined ? { ollamaError } : {}),
        }
        port.postMessage(errorMessage)
      })
  },
  listOllamaModels: (sendResponse) => {
    deps
      .listLocalOllamaModels()
      .then((models) => {
        sendResponse({ models: [...models], status: 'ok' })
      })
      .catch((error: unknown) => {
        const ollamaError = getOllamaErrorDetails(error)
        sendResponse({
          error: error instanceof Error ? error.message : String(error),
          status: 'error',
          ...(ollamaError !== undefined ? { ollamaError } : {}),
        })
      })
  },
  runAiChat: (message, sendResponse) => {
    deps
      .runAiChatRequest(normalizeAiChatRequest(message))
      .then((result) => {
        sendResponse({
          answer: result.answer,
          charts: result.charts,
          reasoning: result.reasoning,
          recordCount: result.recordCount,
          status: 'ok',
          toolTraces: result.toolTraces,
        })
      })
      .catch((error: unknown) => {
        const ollamaError = getOllamaErrorDetails(error)
        sendResponse({
          error: error instanceof Error ? error.message : String(error),
          status: 'error',
          ...(ollamaError !== undefined ? { ollamaError } : {}),
        })
      })
  },
})
