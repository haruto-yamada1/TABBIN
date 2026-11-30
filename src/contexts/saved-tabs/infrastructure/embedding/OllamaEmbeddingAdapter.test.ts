import { afterEach, describe, expect, it, vi } from 'vitest'

import { createOllamaEmbeddingProvider } from './OllamaEmbeddingAdapter'

const qwen = 'qwen3-embedding:0.6b'
const qwenDigest =
  'ac6da0dfba84a81fdbfbaf330198c33cd77c4cdfc53e8bc50eb581914a15621d'
const qwenSize = 639_150_858
const qwenDimensions = 1024
const gemma = 'embeddinggemma:300m'
const gemmaDigest =
  '85462619ee721b466c5927d109d4cb765861907d5417b9109caebc4e614679f1'
const gemmaSize = 621_875_917
const gemmaDimensions = 768

const localModel = (model: string, digest: string, size: number) => ({
  digest,
  name: model,
  size,
})

const qwenTag = localModel(qwen, qwenDigest, qwenSize)
const gemmaTag = localModel(gemma, gemmaDigest, gemmaSize)
const qwenDetails = {
  capabilities: ['embedding'],
  model_info: {
    'general.architecture': 'qwen3',
    'qwen3.embedding_length': qwenDimensions,
  },
}
const gemmaDetails = {
  capabilities: ['embedding'],
  model_info: {
    'general.architecture': 'gemma3',
    'gemma3.embedding_length': gemmaDimensions,
  },
}

const documents = [
  {
    title: '状態の更新',
    url: 'https://synthetic.example/react',
    domain: 'synthetic.example',
  },
  {
    title: 'Data modeling',
    url: 'https://synthetic.example/data',
    domain: 'synthetic.example',
  },
]
const vector = (dimensions: number) =>
  Array.from({ length: dimensions }, (_, index) => (index === 0 ? 1 : 0))

const mockResponses = (...responses: Response[]) =>
  vi.fn(async (_input: URL, _init: RequestInit) => {
    const response = responses.shift()
    if (!response) {
      throw new Error('Unexpected Ollama request')
    }
    return response
  })

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Ollama semantic embedding transport', () => {
  it.each([
    {
      model: qwen,
      origin: 'http://127.0.0.1:11434',
      digest: qwenDigest,
      tag: qwenTag,
      details: qwenDetails,
      dimensions: qwenDimensions,
      inputs: [
        '状態の更新\nsynthetic.example\nhttps://synthetic.example/react',
        'Data modeling\nsynthetic.example\nhttps://synthetic.example/data',
      ],
      queryInput:
        'Instruct: Given a web search query, retrieve saved pages that match it.\nQuery: 以前読んだデータ管理の記事',
    },
    {
      model: gemma,
      origin: 'http://localhost:11434',
      digest: gemmaDigest,
      tag: gemmaTag,
      details: gemmaDetails,
      dimensions: gemmaDimensions,
      inputs: [
        'title: 状態の更新 | text: synthetic.example\nhttps://synthetic.example/react',
        'title: Data modeling | text: synthetic.example\nhttps://synthetic.example/data',
      ],
      queryInput: 'task: search result | query: 以前読んだデータ管理の記事',
    },
  ] as const)(
    'indexes documents in one pinned, loopback request for $model',
    async ({
      model,
      origin,
      digest,
      tag,
      details,
      dimensions,
      inputs,
      queryInput,
    }) => {
      const ref = `sha256:${digest}`
      const rawVector = vector(dimensions)
      const fetcher = mockResponses(
        Response.json({ models: [tag] }),
        Response.json(details),
        Response.json({ model: ref, embeddings: [rawVector, rawVector] }),
        Response.json({ model: ref, embeddings: [rawVector] }),
      )
      const provider = createOllamaEmbeddingProvider({
        fetcher,
        getBaseUrl: () => origin,
      })
      const { signal } = new AbortController()
      const modelSession = await provider.connect(model, signal)
      expect(modelSession.identity).toContain(digest)
      expect(modelSession.dimensions).toBe(dimensions)
      const expected = Float32Array.from(rawVector)
      await expect(
        modelSession.embedDocuments(documents, signal),
      ).resolves.toEqual([expected, expected])
      await expect(
        modelSession.embedQuery('以前読んだデータ管理の記事', signal),
      ).resolves.toEqual(expected)
      expect(fetcher.mock.calls.map(([url]) => url.href)).toEqual([
        `${origin}/api/tags`,
        `${origin}/api/show`,
        `${origin}/api/embed`,
        `${origin}/api/embed`,
      ])
      for (const [_url, init] of fetcher.mock.calls) {
        expect(init.credentials).toBe('omit')
        expect(init.redirect).toBe('error')
      }
      expect(fetcher.mock.calls.map(([, init]) => init.body)).toEqual([
        undefined,
        JSON.stringify({ model: ref }),
        JSON.stringify({ model: ref, input: inputs, truncate: false }),
        JSON.stringify({ model: ref, input: [queryInput], truncate: false }),
      ])
    },
  )

  it('rejects absent, altered, duplicated, and remote selections before inspecting a model', async () => {
    const models = [
      [],
      [{ ...qwenTag, digest: gemmaDigest }],
      [{ ...qwenTag, size: 0 }],
      [{ ...qwenTag, remote_model: 'remote-model' }],
      [{ ...qwenTag, remote_host: 'https://external.example' }],
      [qwenTag, qwenTag],
    ]
    await Promise.all(
      models.map(async (tags) => {
        const fetcher = mockResponses(Response.json({ models: tags }))
        const provider = createOllamaEmbeddingProvider({
          fetcher,
          getBaseUrl: () => 'http://localhost:11434@external.example',
        })
        await expect(
          provider.connect(qwen, new AbortController().signal),
        ).rejects.toThrow(/local embedding model/iu)
        expect(fetcher.mock.calls.map(([url]) => url.href)).toEqual([
          'http://localhost:11434/api/tags',
        ])
      }),
    )
  })

  it.each([
    { ...qwenDetails, capabilities: ['completion'] },
    { ...qwenDetails, remote_model: 'remote-model' },
    { ...qwenDetails, remote_host: 'https://external.example' },
    { ...qwenDetails, model_info: gemmaDetails.model_info },
    {},
  ])(
    'rejects incompatible model details without an embedding call',
    async (details) => {
      const fetcher = mockResponses(
        Response.json({ models: [qwenTag] }),
        Response.json(details),
      )
      const provider = createOllamaEmbeddingProvider({ fetcher })
      await expect(
        provider.connect(qwen, new AbortController().signal),
      ).rejects.toThrow(/local embedding model/iu)
      expect(fetcher.mock.calls.map(([url]) => url.pathname)).toEqual([
        '/api/tags',
        '/api/show',
      ])
    },
  )

  it.each([
    { model: qwen, embeddings: [vector(qwenDimensions)] },
    { model: `sha256:${qwenDigest}`, embeddings: [] },
    { model: `sha256:${qwenDigest}`, embeddings: [[1]] },
    {
      model: `sha256:${qwenDigest}`,
      embeddings: [Array.from({ length: qwenDimensions }, () => 0)],
    },
    {
      model: `sha256:${qwenDigest}`,
      embeddings: [
        Array.from({ length: qwenDimensions }, () => Number.MAX_VALUE),
      ],
    },
  ])(
    'rejects invalid model identity, count, dimensions, or Float32 output',
    async (response) => {
      const fetcher = mockResponses(
        Response.json({ models: [qwenTag] }),
        Response.json(qwenDetails),
        Response.json(response),
      )
      const provider = createOllamaEmbeddingProvider({ fetcher })
      const { signal } = new AbortController()
      const modelSession = await provider.connect(qwen, signal)
      await expect(modelSession.embedQuery('term', signal)).rejects.toThrow(
        /invalid embedding/iu,
      )
    },
  )

  it('rejects an oversized batch without sending document text', async () => {
    const fetcher = mockResponses(
      Response.json({ models: [qwenTag] }),
      Response.json(qwenDetails),
    )
    const provider = createOllamaEmbeddingProvider({ fetcher })
    const { signal } = new AbortController()
    const modelSession = await provider.connect(qwen, signal)
    const oversizedBatch = Array.from({ length: 65 }, () => documents).flat()
    await expect(
      modelSession.embedDocuments(oversizedBatch, signal),
    ).rejects.toThrow(/batch/iu)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('honors cancellation before making a request and passes a bounded signal to fetch', async () => {
    const temporaryTimeout = new AbortController()
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    timeout.mockReturnValue(temporaryTimeout.signal)
    const responses = mockResponses(
      Response.json({ models: [qwenTag] }),
      Response.json(qwenDetails),
    )
    const fetcher = vi.fn(async (url: URL, init: RequestInit) => {
      if (url.pathname !== '/api/embed') {
        return responses(url, init)
      }
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          const reason: unknown = init.signal?.reason
          reject(reason instanceof Error ? reason : new Error('Aborted'))
        })
      })
    })
    const provider = createOllamaEmbeddingProvider({ fetcher })
    const aborted = new AbortController()
    aborted.abort()
    await expect(provider.connect(qwen, aborted.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(fetcher).not.toHaveBeenCalled()

    const active = new AbortController()
    const modelSession = await provider.connect(qwen, active.signal)
    const started = modelSession.embedQuery('synthetic query', active.signal)
    active.abort()
    await expect(started).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(fetcher.mock.calls.at(-1)?.[1].signal?.aborted).toBe(true)

    const bounded = modelSession.embedQuery(
      'second synthetic query',
      new AbortController().signal,
    )
    temporaryTimeout.abort(new DOMException('Timed out', 'TimeoutError'))
    await expect(bounded).rejects.toMatchObject({ name: 'TimeoutError' })
    expect(timeout).toHaveBeenCalledWith(30_000)
  })

  it('returns a payload-free failure for a local HTTP error', async () => {
    const fetcher = mockResponses(
      new Response('private content from a local error', { status: 502 }),
    )
    const provider = createOllamaEmbeddingProvider({ fetcher })
    await expect(
      provider.connect(qwen, new AbortController().signal),
    ).rejects.toThrow(/^Ollama embedding request failed\.$/u)
  })
})
