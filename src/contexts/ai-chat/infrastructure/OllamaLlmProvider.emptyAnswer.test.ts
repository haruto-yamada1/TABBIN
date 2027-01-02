import { tool } from 'ai'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { createRunAiChatService } from '@/contexts/ai-chat/application/services/RunAiChatService'

import { createOllamaLlmProvider } from './OllamaLlmProvider'

type Message = {
  readonly content?: string
  readonly thinking?: string
  readonly tool_calls?: readonly {
    readonly function: { readonly arguments: object; readonly name: string }
  }[]
}

/** Ollama の1回分の応答。実際の SDK と client を通し、HTTP 応答だけを差し替える。 */
const chatResponse = (message: Message) =>
  new Response(
    [
      { done: false, message },
      { done: true, done_reason: 'stop', message: {} },
    ]
      .map((chunk) =>
        JSON.stringify({
          ...chunk,
          created_at: '2027-01-01T00:00:00Z',
          message: { content: '', role: 'assistant', ...chunk.message },
          model: 'llama3',
        }),
      )
      .join('\n'),
  )

const callTool = (name: string): Message => ({
  tool_calls: [{ function: { arguments: {}, name } }],
})

const chartSpec = (data: { count: number; label: string }[]) => ({
  data,
  series: [{ colorToken: 'chart-1', dataKey: 'count', label: '件数' }],
  title: 'chart',
  type: 'bar' as const,
})

const toolReturning = (output: object) =>
  tool({ execute: async () => output, inputSchema: z.object({}) })

const tools = {
  generateAnalyticsChart: toolReturning({
    chartSpecs: [chartSpec([{ count: 1, label: 'example.com' }])],
  }),
  generateEmptyChart: toolReturning({ chartSpecs: [chartSpec([])] }),
  listSavedUrls: toolReturning({ items: [] }),
  proposeSavedTabsAction: toolReturning({
    proposal: { kind: 'delete_urls', urlIds: ['url-1'] },
  }),
}

/** Ollama が replies を順に返すとして実行する。最後の応答は繰り返す。 */
const run = async (replies: readonly Message[]) => {
  let requestCount = 0
  const service = createRunAiChatService({
    createEmptyAnswerNotice: ({ maxSteps, reason }) => `${reason}:${maxSteps}`,
    createReasoning: () => 'reasoning',
    inferFallbackCharts: () => [],
    provider: createOllamaLlmProvider({
      baseUrl: 'http://localhost:11434',
      fetchImpl: async () => {
        const reply = replies[Math.min(requestCount, replies.length - 1)]
        requestCount += 1
        return chatResponse(reply ?? {})
      },
    }),
    resolveToolTitle: (toolName) => toolName,
  })
  const result = await service.run({
    createTools: () => tools,
    instructions: 'system',
    messages: [{ content: '質問', role: 'user' }],
    model: 'llama3',
    prompt: '質問',
    records: [],
  })
  return { ...result, requestCount }
}

describe('AI が文章を返さずに終わる場合', () => {
  it('ツール呼び出しだけで上限の5回に達したら、上限の案内を返す', async () => {
    const result = await run([callTool('listSavedUrls')])

    expect(result.requestCount).toBe(5)
    expect(result.answer).toBe('step-limit:5')
  })

  it.each([
    ['何も返さない', [{}]],
    ['空白だけを返す', [{ content: ' \n\n ' }]],
    ['考えた過程だけを返す', [{ thinking: '考え中' }]],
    ['ツールの後に何も返さない', [callTool('listSavedUrls'), {}]],
    ['データのないグラフだけを返す', [callTool('generateEmptyChart'), {}]],
  ])('%sと、本文がない案内を返す', async (_label, replies) => {
    const result = await run(replies)

    expect(result.answer).toBe('no-text:5')
  })

  it('グラフだけの回答は、案内を足さない', async () => {
    const result = await run([callTool('generateAnalyticsChart'), {}])

    expect(result.answer).toBe('')
    expect(result.charts).toHaveLength(1)
  })

  it.each([
    ['ツールの直後に終わる', [callTool('proposeSavedTabsAction'), {}]],
    [
      '上限の5回目で作られる',
      [
        callTool('listSavedUrls'),
        callTool('listSavedUrls'),
        callTool('listSavedUrls'),
        callTool('listSavedUrls'),
        callTool('proposeSavedTabsAction'),
      ],
    ],
  ])('整理案だけの回答が%s場合は、案内を足さない', async (_label, replies) => {
    // 呼び出し ID は応答ごとに振り直されるため、件数は固定しない。
    const result = await run(replies)

    expect(result.answer).toBe('')
    expect(result.toolTraces.map(({ toolName }) => toolName)).toContain(
      'proposeSavedTabsAction',
    )
  })

  it('整理案の作成に失敗して本文もなければ、案内を返す', async () => {
    // tools にない名前の呼び出しは、SDK が失敗として扱い結果を作らない。
    const result = await run([callTool('unknownTool'), {}])

    expect(result.answer).toBe('no-text:5')
  })
})
