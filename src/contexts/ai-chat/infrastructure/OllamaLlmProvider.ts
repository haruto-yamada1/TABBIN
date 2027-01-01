import { isStepCount, streamText } from 'ai'
import type { ModelMessage, ToolSet } from 'ai'
import { createOllama } from 'ai-sdk-ollama'

import type {
  LlmGenerateRequest,
  LlmGenerateResult,
  LlmModelCatalogPort,
  LlmModelOption,
  LlmProviderPort,
} from '@/contexts/ai-chat/application/ports/LlmProviderPort'
import {
  AiChatProviderError,
  classifyAiChatError,
  isConnectionError,
} from '@/contexts/ai-chat/domain/aiChatError'

const HTTP_FORBIDDEN = 403

const isRecordLike = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const parseRecord = (value: unknown): Record<string, unknown> => {
  if (!isRecordLike(value)) {
    return {}
  }
  const result: Record<string, unknown> = {}
  for (const key of Object.keys(value)) {
    result[key] = structuredClone(Reflect.get(value, key))
  }
  return result
}

const getStringValue = (
  record: Record<string, unknown>,
  key: string,
): string | undefined => {
  const value = record[key]
  return typeof value === 'string' ? value : undefined
}

/**
 * Ollama 向け LLM Provider adapter。
 * AI SDK (streamText / ai-sdk-ollama) の型と呼び出しはこのファイルへ閉じ込め、
 * 失敗は Error Contract の分類 (AiChatProviderError) へ変換して投げる。
 * 接続先は呼び出し側が production network policy で解決した baseURL だけを使う。
 */
export const createOllamaLlmProvider = ({
  baseUrl,
  fetchImpl = async (...args: Parameters<typeof fetch>) => fetch(...args),
}: {
  baseUrl: string
  fetchImpl?: typeof fetch
}): LlmProviderPort & LlmModelCatalogPort => {
  const generate = async (
    request: LlmGenerateRequest,
  ): Promise<LlmGenerateResult> => {
    const { signal } = request
    const ollama = createOllama({
      baseURL: baseUrl,
      // ollama の client は chat へ渡された signal を無視するため、HTTP 要求へ
      // 直接つなぐ。つながないと、中断後も Ollama が生成を続ける。
      fetch: async (input, init) =>
        fetchImpl(input, {
          ...init,
          ...(signal !== undefined
            ? {
                signal: init?.signal
                  ? AbortSignal.any([signal, init.signal])
                  : signal,
              }
            : {}),
        }),
    })

    try {
      // streamText は失敗を投げずに onError へ渡す。途中の step まで成功した
      // 応答を完了扱いにしないよう、最初の失敗を控えて読み終えた後に投げる。
      let failure: { readonly error: unknown } | undefined
      const result = streamText({
        ...(signal !== undefined ? { abortSignal: signal } : {}),
        instructions: request.instructions,
        messages: request.messages.map((message): ModelMessage =>
          message.role === 'user'
            ? {
                content:
                  typeof message.content === 'string'
                    ? message.content
                    : message.content.map((part) =>
                        part.type === 'text'
                          ? { text: part.text, type: 'text' as const }
                          : {
                              data: part.data,
                              mediaType: part.mediaType,
                              type: 'file' as const,
                            },
                      ),
                role: 'user' as const,
              }
            : {
                content:
                  typeof message.content === 'string' ? message.content : '',
                role: message.role,
              },
        ),
        model: ollama(request.model),
        onError: ({ error }) => {
          failure ??= { error }
        },
        onStepEnd: (stepResult) => {
          request.onStep?.({
            toolCalls: stepResult.toolCalls,
            toolResults: stepResult.toolResults,
          })
        },
        stopWhen: isStepCount(request.maxSteps),
        // Tool 群は infrastructure (AiChatToolSet) が AI SDK 形式で構築済み。
        // Port 境界では不透明な Record として受け取り、ここでだけ SDK へ渡す。
        // eslint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- Port の不透明な tool 群を SDK の ToolSet へ戻す唯一の変換点
        tools: request.tools as ToolSet,
      })

      await result.consumeStream()
      signal?.throwIfAborted()
      if (failure !== undefined) {
        throw failure.error
      }

      const [steps, text, toolCalls, toolResults] = await Promise.all([
        result.steps,
        result.text,
        result.toolCalls,
        result.toolResults,
      ])
      return { steps, text, toolCalls, toolResults }
    } catch (error) {
      throw new AiChatProviderError(classifyAiChatError(error), error)
    }
  }

  const listModels = async (): Promise<LlmModelOption[]> => {
    let response: Response

    try {
      response = await fetchImpl(`${baseUrl}/api/tags`, {
        method: 'GET',
      })
    } catch (error) {
      throw new AiChatProviderError(
        isConnectionError(error) ? 'connection' : classifyAiChatError(error),
        error,
      )
    }

    if (response.status === HTTP_FORBIDDEN) {
      throw new AiChatProviderError('forbidden', new Error('403 Forbidden'))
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

  return { generate, listModels }
}
