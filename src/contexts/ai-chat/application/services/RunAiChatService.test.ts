import { describe, expect, it } from 'vitest'

import type {
  LlmGenerateRequest,
  LlmProviderPort,
} from '@/contexts/ai-chat/application/ports/LlmProviderPort'
import { createRunAiChatService } from '@/contexts/ai-chat/application/services/RunAiChatService'
import { AiChatProviderError } from '@/contexts/ai-chat/domain/aiChatError'
import type { SavedUrlRecord } from '@/contexts/ai-chat/domain/savedUrlQuery'

const record: SavedUrlRecord = {
  domain: 'example.com',
  id: 'url-1',
  parentCategories: [],
  projectCategories: [],
  savedAt: 1,
  savedInProjects: [],
  savedInTabGroups: [],
  subCategories: [],
  title: 'Example',
  url: 'https://example.com',
}

const createService = (provider: LlmProviderPort) =>
  createRunAiChatService({
    createEmptyAnswerNotice: ({ maxSteps, reason }) => `${reason}:${maxSteps}`,
    createReasoning: ({ recordCount, toolTraces }) =>
      `records=${recordCount} tools=${toolTraces.length}`,
    inferFallbackCharts: () => [
      {
        data: [{ count: 1, label: 'example.com' }],
        series: [{ colorToken: 'chart-1', dataKey: 'count', label: '件数' }],
        title: 'fallback',
        type: 'bar',
      },
    ],
    provider,
    resolveToolTitle: (toolName) => `title:${toolName}`,
  })

const baseInput = {
  createTools: () => ({}),
  instructions: 'system',
  messages: [{ content: 'hello', role: 'user' as const }],
  model: 'model',
  prompt: 'hello',
  records: [record],
}

describe('createRunAiChatService', () => {
  it('fake provider だけで実行でき、tool 開始と step の途中経過を通知する', async () => {
    const updates: { toolTraces: readonly { state: string }[] }[] = []
    const provider: LlmProviderPort = {
      generate: async (request: LlmGenerateRequest) => {
        request.onStep?.({
          toolCalls: [{ input: {}, toolCallId: 'call-1', toolName: 'search' }],
          toolResults: [{ output: { items: [1] }, toolCallId: 'call-1' }],
        })
        return {
          text: 'answer',
          toolCalls: [{ input: {}, toolCallId: 'call-1', toolName: 'search' }],
          toolResults: [{ output: { items: [1] }, toolCallId: 'call-1' }],
        }
      },
    }
    const service = createService(provider)
    const result = await service.run({
      ...baseInput,
      createTools: (onToolCallStart) => {
        onToolCallStart({
          input: {},
          toolCallId: 'call-1',
          toolName: 'search',
        })
        return {}
      },
      onStepUpdate: (update) => updates.push(update),
    })

    expect(result.answer).toBe('answer')
    expect(result.recordCount).toBe(1)
    expect(result.toolTraces).toStrictEqual([
      expect.objectContaining({
        state: 'output-available',
        title: 'title:search',
        toolCallId: 'call-1',
      }),
    ])
    expect(updates[0]?.toolTraces[0]?.state).toBe('input-available')
  })

  it('tool 出力の chart を優先し、無い場合は chart 要求 prompt で fallback する', async () => {
    const provider: LlmProviderPort = {
      generate: async () => ({ text: 'answer' }),
    }
    const service = createService(provider)

    const fallback = await service.run({
      ...baseInput,
      prompt: 'カテゴリの割合を円グラフで見せて',
    })
    expect(fallback.charts).toHaveLength(1)
    expect(fallback.charts[0]?.title).toBe('fallback')

    const plain = await service.run({ ...baseInput, prompt: 'hello' })
    expect(plain.charts).toStrictEqual([])
  })

  it('abort では途中経過を通知済みのまま AiChatProviderError を投げる', async () => {
    const updates: unknown[] = []
    const abortError = new Error('The operation was aborted')
    abortError.name = 'AbortError'
    const provider: LlmProviderPort = {
      generate: async (request: LlmGenerateRequest) => {
        request.onStep?.({
          toolCalls: [{ input: {}, toolCallId: 'call-1', toolName: 'search' }],
          toolResults: [],
        })
        throw abortError
      },
    }
    const service = createService(provider)

    const error = await service
      .run({
        ...baseInput,
        onStepUpdate: (update) => updates.push(update),
        signal: new AbortController().signal,
      })
      .catch((error_: unknown) => error_)

    expect(error).toBeInstanceOf(AiChatProviderError)
    expect(error).toMatchObject({ kind: 'aborted' })
    expect(updates).toHaveLength(1)
  })

  it('切断 (connection) と部分成功後の失敗を分類し、完了済み step を保持する', async () => {
    const updates: { toolTraces: readonly unknown[] }[] = []
    const provider: LlmProviderPort = {
      generate: async (request: LlmGenerateRequest) => {
        request.onStep?.({
          toolCalls: [{ input: {}, toolCallId: 'call-1', toolName: 'search' }],
          toolResults: [{ output: ['a'], toolCallId: 'call-1' }],
        })
        throw new TypeError('Failed to fetch')
      },
    }
    const service = createService(provider)

    const error = await service
      .run({
        ...baseInput,
        onStepUpdate: (update) => updates.push(update),
      })
      .catch((error_: unknown) => error_)

    expect(error).toMatchObject({ kind: 'connection' })
    // 部分成功: 失敗前に完了した step のトレースは通知済みである。
    expect(updates.at(-1)?.toolTraces).toStrictEqual([
      expect.objectContaining({ state: 'output-available' }),
    ])
  })

  it('分類済みエラーはそのまま透過し、signal を provider へ渡す', async () => {
    const controller = new AbortController()
    const classified = new AiChatProviderError('forbidden', new Error('403'))
    let receivedSignal: AbortSignal | undefined
    const provider: LlmProviderPort = {
      generate: async (request: LlmGenerateRequest) => {
        receivedSignal = request.signal
        throw classified
      },
    }
    const service = createService(provider)

    await expect(
      service.run({ ...baseInput, signal: controller.signal }),
    ).rejects.toBe(classified)
    expect(receivedSignal).toBe(controller.signal)
  })
})
