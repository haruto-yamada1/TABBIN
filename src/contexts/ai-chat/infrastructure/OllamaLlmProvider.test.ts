import { afterEach, describe, expect, it, vi } from 'vitest'

import { createOllamaLlmProvider } from './OllamaLlmProvider'

const tagsResponse = (models: unknown) =>
  new Response(JSON.stringify({ models }), {
    headers: { 'Content-Type': 'application/json' },
    status: 200,
  })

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
