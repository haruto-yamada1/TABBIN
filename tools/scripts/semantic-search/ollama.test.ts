import { embedMany } from 'ai'
import { createOllama } from 'ai-sdk-ollama'
import { describe, expect, it, vi } from 'vitest'

import { openBenchmarkOllama, redactUrlQuery } from './ollama'

const model = 'qwen3-embedding:0.6b'
const origin = 'http://127.0.0.1:11434'
const vector = [1, 0]

const requestUrl = (input: RequestInfo | URL): URL =>
  new URL(input instanceof Request ? input.url : input)
const parseRequestBody = (init: RequestInit | undefined): unknown => {
  if (typeof init?.body !== 'string') {
    throw new TypeError('Expected a JSON request')
  }
  return JSON.parse(init.body)
}

function mockOllama(capabilities: string[] = ['embedding']) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = requestUrl(input)
    if (url.pathname === '/api/version') {
      return Response.json({ version: '0.40.15' })
    }
    if (url.pathname === '/api/tags') {
      return Response.json({
        models: [{ name: model, digest: 'b'.repeat(64), size: 639_000_000 }],
      })
    }
    if (url.pathname === '/api/show') {
      return Response.json({ capabilities })
    }

    const body: unknown = parseRequestBody(init)
    const values =
      typeof body === 'object' && body !== null && 'input' in body
        ? body.input
        : undefined
    const count = Array.isArray(values) ? values.length : 1
    return Response.json({
      model,
      embeddings: Array.from({ length: count }, () => vector),
    })
  })
}

describe('semantic search benchmark transport', () => {
  it('sends one native request for a batch, while the installed SDK sends one per text', async () => {
    const fetcher = mockOllama()
    const benchmark = await openBenchmarkOllama(model, fetcher)
    const values = ['First title', '日本語のタイトル']

    const sdk = createOllama({ baseURL: origin, fetch: fetcher })
    await embedMany({ model: sdk.embedding(model), values, maxRetries: 0 })
    const sdkRequests = fetcher.mock.calls.filter(
      ([url]) => requestUrl(url).pathname === '/api/embed',
    )
    fetcher.mockClear()
    const embeddings = await benchmark.embedBatch(values)

    expect(embeddings.map((entry) => [...entry])).toEqual([vector, vector])
    expect(sdkRequests).toHaveLength(values.length)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      new URL('/api/embed', origin),
      expect.objectContaining({ redirect: 'error', credentials: 'omit' }),
    )
    expect(parseRequestBody(fetcher.mock.calls[0]?.[1])).toMatchObject({
      model,
      input: values,
    })
  })

  it('rejects undeclared and non-embedding models before dispatching any texts', async () => {
    const fetcher = mockOllama(['completion'])
    await expect(openBenchmarkOllama('other:cloud', fetcher)).rejects.toThrow(
      'Select a benchmark model',
    )
    expect(fetcher).not.toHaveBeenCalled()
    await expect(openBenchmarkOllama(model, fetcher)).rejects.toThrow(
      'does not advertise embedding',
    )
    expect(
      fetcher.mock.calls.map(([url]) => requestUrl(url).pathname),
    ).not.toContain('/api/embed')
  })

  it('removes credentials, query parameters and fragments even inside text', () => {
    expect(
      redactUrlQuery(
        'Find https://user:secret@docs.example/page?token=private#anchor now',
      ),
    ).toBe('Find https://docs.example/page now')
  })
})
