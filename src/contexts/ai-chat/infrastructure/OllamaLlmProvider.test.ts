import { tool } from 'ai'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import type { LlmGenerateRequest } from '@/contexts/ai-chat/application/ports/LlmProviderPort'

import { createOllamaLlmProvider } from './OllamaLlmProvider'

const tagsResponse = (models: unknown) => Response.json({ models })

describe('createOllamaLlmProvider.listModels', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('注入された fetch でモデル一覧を取得する', async () => {
    const fetchImpl = vi.fn(async () =>
      tagsResponse([
        {
          details: { parameter_size: '8B' },
          modified_at: '2026-01-01T00:00:00Z',
          name: 'qwen3.5:0.8b',
        },
        { name: '' },
        null,
      ]),
    )
    const provider = createOllamaLlmProvider({
      baseUrl: 'http://localhost:11434',
      fetchImpl: fetchImpl as typeof fetch,
    })

    await expect(provider.listModels()).resolves.toEqual([
      {
        label: 'qwen3.5:0.8b (8B)',
        modifiedAt: '2026-01-01T00:00:00Z',
        name: 'qwen3.5:0.8b',
      },
    ])
    expect(fetchImpl).toHaveBeenCalledWith('http://localhost:11434/api/tags', {
      method: 'GET',
    })
  })

  it('fetch が注入されなければ既定の fetch を使う', async () => {
    const globalFetch = vi.fn(async () => tagsResponse([{ name: 'llama3' }]))
    vi.stubGlobal('fetch', globalFetch)
    const provider = createOllamaLlmProvider({
      baseUrl: 'http://localhost:11434',
    })

    await expect(provider.listModels()).resolves.toEqual([
      { label: 'llama3', name: 'llama3' },
    ])
    expect(globalFetch).toHaveBeenCalledWith(
      'http://localhost:11434/api/tags',
      { method: 'GET' },
    )
  })

  it('応答が ok でなければ失敗する', async () => {
    const provider = createOllamaLlmProvider({
      baseUrl: 'http://localhost:11434',
      fetchImpl: async () => new Response('nope', { status: 500 }),
    })

    await expect(provider.listModels()).rejects.toThrow(
      'Failed to fetch Ollama models',
    )
  })
})

const createRequest = (
  overrides: Partial<LlmGenerateRequest> = {},
): LlmGenerateRequest => ({
  instructions: 'system',
  maxSteps: 5,
  messages: [{ content: '質問', role: 'user' }],
  model: 'llama3',
  tools: {},
  ...overrides,
})

type ChatChunk = {
  readonly content?: string
  readonly done?: boolean
  readonly toolCall?: { readonly arguments: unknown; readonly name: string }
}

const encodeChunk = ({ content = '', done = false, toolCall }: ChatChunk) =>
  new TextEncoder().encode(
    `${JSON.stringify({
      created_at: '2027-01-01T00:00:00Z',
      done,
      ...(done ? { done_reason: 'stop' } : {}),
      message: {
        content,
        role: 'assistant',
        ...(toolCall ? { tool_calls: [{ function: toolCall }] } : {}),
      },
      model: 'llama3',
    })}\n`,
  )

/** 実際の SDK と client を通し、HTTP 応答だけを差し替える。 */
const chatResponse = (chunks: readonly ChatChunk[], failure?: Error) =>
  new Response(
    new ReadableStream({
      start: (controller) => {
        for (const chunk of chunks) {
          controller.enqueue(encodeChunk(chunk))
        }
        if (failure) {
          controller.error(failure)
          return
        }
        controller.close()
      },
    }),
  )

const createProvider = (fetchImpl: typeof fetch) =>
  createOllamaLlmProvider({ baseUrl: 'http://localhost:11434', fetchImpl })

describe('createOllamaLlmProvider.generate', () => {
  it('応答を stream で受け取り、分割された本文をつなげて返す', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      chatResponse([{ content: '分割' }, { content: '回答' }, { done: true }]),
    )

    await expect(
      createProvider(fetchImpl).generate(createRequest()),
    ).resolves.toMatchObject({ text: '分割回答' })

    const [url, init] = fetchImpl.mock.calls[0] ?? []
    expect(url).toBe('http://localhost:11434/api/chat')
    await expect(
      new Request('http://localhost:11434/api/chat', init).json(),
    ).resolves.toMatchObject({ stream: true })
  })

  it('ツールを実行した step を通知し、次の step の本文を返す', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        chatResponse([
          { toolCall: { arguments: { page: 1 }, name: 'listUrls' } },
          { done: true },
        ]),
      )
      .mockResolvedValueOnce(
        chatResponse([{ content: '1件です' }, { done: true }]),
      )
    const onStep = vi.fn()

    const result = await createProvider(fetchImpl).generate(
      createRequest({
        onStep,
        tools: {
          listUrls: tool({
            execute: async ({ page }) => ({ items: [`url-${page}`] }),
            inputSchema: z.object({ page: z.number() }),
          }),
        },
      }),
    )

    expect(result.text).toBe('1件です')
    expect(result.steps).toHaveLength(2)
    expect(result.toolResults).toMatchObject([
      { output: { items: ['url-1'] }, toolName: 'listUrls' },
    ])
    expect(onStep).toHaveBeenCalledTimes(2)
    expect(onStep.mock.calls[0]?.[0]).toMatchObject({
      toolCalls: [{ input: { page: 1 }, toolName: 'listUrls' }],
    })
  })

  it.each([
    ['最初の応答を待つ間', []],
    ['本文の受信中', [{ content: '途中' }]],
  ])('%sに中断すると HTTP 要求も中断する', async (_label, chunks) => {
    const controller = new AbortController()
    const requested = Promise.withResolvers<AbortSignal>()
    const fetchImpl: typeof fetch = async (_input, init) => {
      const signal = init?.signal
      if (!signal) {
        throw new Error('signal が HTTP 要求へ渡されていない')
      }
      const aborted = new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'))
        })
      })
      requested.resolve(signal)
      if (chunks.length === 0) {
        return aborted
      }
      return new Response(
        new ReadableStream({
          start: async (streamController) => {
            for (const chunk of chunks) {
              streamController.enqueue(encodeChunk(chunk))
            }
            await aborted.catch((error: unknown) => {
              streamController.error(error)
            })
          },
        }),
      )
    }

    const outcome = createProvider(fetchImpl)
      .generate(createRequest({ signal: controller.signal }))
      .catch((error: unknown) => error)
    const signal = await requested.promise
    expect(signal.aborted).toBe(false)
    controller.abort()

    expect(signal.aborted).toBe(true)
    expect(await outcome).toMatchObject({
      kind: 'aborted',
      name: 'AiChatProviderError',
    })
  })

  it.each([
    ['接続できない', new TypeError('Failed to fetch'), 'connection'],
    ['想定外の失敗', new Error('model unavailable'), 'unknown'],
  ])('%s場合は分類したエラーを投げる', async (_label, failure, kind) => {
    await expect(
      createProvider(async () => {
        throw failure
      }).generate(createRequest()),
    ).rejects.toMatchObject({ kind, message: failure.message })
  })

  it('403 は Origin 拒否として分類する', async () => {
    await expect(
      createProvider(
        async () =>
          new Response(null, { status: 403, statusText: 'Forbidden' }),
      ).generate(createRequest()),
    ).rejects.toMatchObject({ kind: 'forbidden' })
  })

  it('ツール実行後の step で通信が切れたら、途中の結果を完了扱いにしない', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        chatResponse([
          { toolCall: { arguments: {}, name: 'listUrls' } },
          { done: true },
        ]),
      )
      .mockResolvedValueOnce(
        chatResponse([{ content: '途中' }], new TypeError('network error')),
      )

    await expect(
      createProvider(fetchImpl).generate(
        createRequest({
          tools: {
            listUrls: tool({
              execute: async () => [],
              inputSchema: z.object({}),
            }),
          },
        }),
      ),
    ).rejects.toMatchObject({ kind: 'connection', message: 'network error' })
  })
})
