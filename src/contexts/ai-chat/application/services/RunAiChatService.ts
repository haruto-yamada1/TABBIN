import type {
  AiChatToolCallStartHandler,
  AiChatToolSet,
} from '@/contexts/ai-chat/application/ports/AiChatToolPort'
import type {
  LlmGenerateResult,
  LlmProviderMessage,
  LlmProviderPort,
} from '@/contexts/ai-chat/application/ports/LlmProviderPort'
import {
  AiChatProviderError,
  classifyAiChatError,
} from '@/contexts/ai-chat/domain/aiChatError'
import type { AiChartSpec } from '@/contexts/ai-chat/domain/chartSpec'
import {
  getChartsFromToolTraces,
  shouldFallbackToInterestCharts,
} from '@/contexts/ai-chat/domain/chartSpec'
import type { SavedUrlRecord } from '@/contexts/ai-chat/domain/savedUrlQuery'
import type { AiChatToolTraceLike } from '@/contexts/ai-chat/domain/toolTrace'
import {
  createToolTraces,
  createToolTracesFromParts,
  mergeToolTraces,
} from '@/contexts/ai-chat/domain/toolTrace'

/** AI Chat 実行の途中経過。streaming 表示へそのまま渡す。 */
export type AiChatStepUpdate = {
  readonly charts?: AiChartSpec[]
  readonly reasoning: string
  readonly toolTraces: AiChatToolTraceLike[]
}

/** AI Chat 実行の入力。設定・prompt・履歴は呼び出し側が用意する。 */
export type RunAiChatInput = {
  readonly createTools: (
    onToolCallStart: AiChatToolCallStartHandler,
  ) => AiChatToolSet
  readonly instructions: string
  readonly maxSteps?: number
  readonly messages: readonly LlmProviderMessage[]
  readonly model: string
  readonly onStepUpdate?: (update: AiChatStepUpdate) => void
  readonly prompt: string
  readonly records: readonly SavedUrlRecord[]
  readonly signal?: AbortSignal
}

/** AI Chat 実行の結果。 */
export type RunAiChatResult = {
  readonly answer: string
  readonly charts: AiChartSpec[]
  readonly reasoning: string
  readonly recordCount: number
  readonly toolTraces: AiChatToolTraceLike[]
}

/** AI Chat 実行 UseCase の依存。文言と興味推定は呼び出し側が注入する。 */
export type RunAiChatDeps = {
  readonly createReasoning: (args: {
    prompt: string
    recordCount: number
    toolTraces: AiChatToolTraceLike[]
  }) => string
  readonly inferFallbackCharts: (
    records: readonly SavedUrlRecord[],
  ) => AiChartSpec[]
  readonly provider: LlmProviderPort
  readonly resolveToolTitle: (toolName: string) => string
}

const MAX_AI_CHAT_STEPS = 5

/**
 * LLM Provider Port 経由で AI Chat を実行する UseCase。
 * SDK / ブラウザへは依存せず、tool 開始・step 完了のたびに途中経過を通知する。
 * Provider の失敗は Error Contract (AiChatProviderError) へ分類して投げ、
 * 中断・切断時も途中経過は通知済みの状態で終了する。
 */
export const createRunAiChatService = (deps: RunAiChatDeps) => {
  const run = async (input: RunAiChatInput): Promise<RunAiChatResult> => {
    let streamedToolTraces: AiChatToolTraceLike[] = []

    const emitUpdate = (): void => {
      input.onStepUpdate?.({
        reasoning: deps.createReasoning({
          prompt: input.prompt,
          recordCount: input.records.length,
          toolTraces: streamedToolTraces,
        }),
        toolTraces: streamedToolTraces,
      })
    }

    // ツール呼び出しの開始時に実行中トレースを届ける。
    // step 完了時だけでは、実行中の進捗表示が実運用で現れない。
    const onToolCallStart: AiChatToolCallStartHandler = (toolCall) => {
      streamedToolTraces = mergeToolTraces(streamedToolTraces, [
        {
          errorText: undefined,
          input: toolCall.input,
          output: undefined,
          state: 'input-available',
          title: deps.resolveToolTitle(toolCall.toolName),
          toolCallId: toolCall.toolCallId,
          toolName: toolCall.toolName,
          type: 'dynamic-tool',
        },
      ])
      emitUpdate()
    }

    const tools = input.createTools(onToolCallStart)

    let result: LlmGenerateResult
    try {
      result = await deps.provider.generate({
        instructions: input.instructions,
        maxSteps: input.maxSteps ?? MAX_AI_CHAT_STEPS,
        messages: input.messages,
        model: input.model,
        onStep: (step) => {
          streamedToolTraces = mergeToolTraces(
            streamedToolTraces,
            createToolTracesFromParts({
              resolveToolTitle: deps.resolveToolTitle,
              ...(step.toolCalls !== undefined
                ? { toolCalls: [...step.toolCalls] }
                : {}),
              ...(step.toolResults !== undefined
                ? { toolResults: [...step.toolResults] }
                : {}),
            }),
          )
          emitUpdate()
        },
        ...(input.signal !== undefined ? { signal: input.signal } : {}),
        tools,
      })
    } catch (error) {
      if (error instanceof AiChatProviderError) {
        throw error
      }
      throw new AiChatProviderError(classifyAiChatError(error), error)
    }

    const toolTraces = mergeToolTraces(
      streamedToolTraces,
      createToolTraces(result, deps.resolveToolTitle),
    )
    const toolCharts = getChartsFromToolTraces(toolTraces)
    const fallbackCharts =
      toolCharts.length === 0 && shouldFallbackToInterestCharts(input.prompt)
        ? deps.inferFallbackCharts(input.records)
        : []

    return {
      answer: result.text,
      charts: toolCharts.length > 0 ? toolCharts : fallbackCharts,
      reasoning: deps.createReasoning({
        prompt: input.prompt,
        recordCount: input.records.length,
        toolTraces,
      }),
      recordCount: input.records.length,
      toolTraces,
    }
  }

  return { run }
}
