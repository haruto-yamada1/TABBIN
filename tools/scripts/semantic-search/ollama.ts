import { z } from 'zod'

const origin = 'http://127.0.0.1:11434'
const models = ['qwen3-embedding:0.6b', 'embeddinggemma:300m'] as const
const modelSchema = z.enum(models)
const installedModelsSchema = z.object({
  models: z.array(
    z.object({
      name: z.string(),
      digest: z.string(),
      size: z.number(),
      remote_model: z.string().optional(),
      remote_host: z.string().optional(),
    }),
  ),
})
const detailsSchema = z.object({
  capabilities: z.array(z.string()),
  remote_model: z.string().optional(),
  remote_host: z.string().optional(),
})
const embeddingsSchema = z.object({
  model: z.string(),
  embeddings: z.array(z.array(z.number())),
})

type LoopbackFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>

export const redactUrlQuery = (value: string): string =>
  value.replaceAll(/https?:\/\/[^\s]+/gi, (candidate) => {
    if (!URL.canParse(candidate)) {
      return '[URL]'
    }

    const url = new URL(candidate)
    return `${url.origin}${url.pathname}`
  })

export const openBenchmarkOllama = async (
  inputModel: string,
  fetcher: LoopbackFetch = globalThis.fetch,
) => {
  const parsedModel = modelSchema.safeParse(inputModel)
  if (!parsedModel.success) {
    throw new Error(`Select a benchmark model: ${models.join(', ')}`)
  }
  const model = parsedModel.data

  const request = async (
    path: '/api/version' | '/api/tags' | '/api/show' | '/api/embed',
    body?: object,
    signal?: AbortSignal,
  ): Promise<unknown> => {
    const timeout = AbortSignal.timeout(30_000)
    const content: RequestInit =
      body === undefined
        ? {}
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
    const response = await fetcher(new URL(path, origin), {
      ...content,
      credentials: 'omit',
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
    if (!response.ok) {
      throw new Error(`Ollama ${path} returned HTTP ${response.status}`)
    }
    return response.json()
  }

  const { version } = z
    .object({ version: z.string() })
    .parse(await request('/api/version'))
  const { models: installedModels } = installedModelsSchema.parse(
    await request('/api/tags'),
  )
  const localModel = installedModels.find((entry) => entry.name === model)
  if (
    !localModel?.size ||
    !localModel.digest ||
    localModel.remote_host ||
    localModel.remote_model
  ) {
    throw new Error(`A local copy of ${model} is required`)
  }

  const details = detailsSchema.parse(await request('/api/show', { model }))
  if (
    !details.capabilities.includes('embedding') ||
    details.remote_model ||
    details.remote_host
  ) {
    throw new Error(`${model} does not advertise embedding as a local model`)
  }

  let dimensions: number | undefined
  const embedBatch = async (
    texts: readonly string[],
    options: { signal?: AbortSignal; unloadAfter?: boolean } = {},
  ): Promise<Float32Array[]> => {
    if (texts.length === 0 || texts.length > 64) {
      throw new Error('Pass between 1 and 64 texts per batch')
    }

    const result = embeddingsSchema.parse(
      await request(
        '/api/embed',
        {
          model,
          input: texts.map(redactUrlQuery),
          truncate: false,
          ...(options.unloadAfter ? { keep_alive: 0 } : {}),
        },
        options.signal,
      ),
    )
    const batchDimensions = dimensions ?? result.embeddings[0]?.length
    if (
      result.model !== model ||
      result.embeddings.length !== texts.length ||
      !batchDimensions
    ) {
      throw new Error('Ollama returned an unexpected model or embedding count')
    }

    const vectors = result.embeddings.map((entry) => {
      const vector = Float32Array.from(entry)
      if (
        vector.length !== batchDimensions ||
        !vector.every(Number.isFinite) ||
        !vector.some(Boolean)
      ) {
        throw new Error('Ollama returned an invalid embedding')
      }
      return vector
    })
    dimensions = batchDimensions
    return vectors
  }

  const documentInput = (title: string, url: string, domain: string): string =>
    model === 'embeddinggemma:300m'
      ? `title: ${title} | text: ${domain}\n${url}`
      : `${title}\n${domain}\n${url}`
  const queryInput = (query: string): string =>
    model === 'embeddinggemma:300m'
      ? `task: search result | query: ${query}`
      : `Instruct: Given a web search query, retrieve saved pages that match it.\nQuery: ${query}`

  return {
    model,
    version,
    digest: localModel.digest,
    modelBytes: localModel.size,
    embedBatch,
    documentInput,
    queryInput,
  }
}
