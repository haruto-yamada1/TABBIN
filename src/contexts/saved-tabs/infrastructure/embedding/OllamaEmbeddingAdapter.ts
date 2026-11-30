import { z } from 'zod'

import { resolveOllamaBaseUrl } from '@/constants/productionNetworkPolicy'
import type {
  EmbeddingProvider,
  SemanticEmbeddingDocument,
  SemanticEmbeddingModel,
} from '@/contexts/saved-tabs/application/ports/EmbeddingProviderPort'
import { semanticEmbeddingModels } from '@/contexts/saved-tabs/application/ports/EmbeddingProviderPort'

const localReleases = {
  'embeddinggemma:300m': {
    digest: '85462619ee721b466c5927d109d4cb765861907d5417b9109caebc4e614679f1',
    dimensions: 768,
    dimensionField: 'gemma3.embedding_length',
  },
  'qwen3-embedding:0.6b': {
    digest: 'ac6da0dfba84a81fdbfbaf330198c33cd77c4cdfc53e8bc50eb581914a15621d',
    dimensions: 1024,
    dimensionField: 'qwen3.embedding_length',
  },
} satisfies Record<
  SemanticEmbeddingModel,
  { digest: string; dimensions: number; dimensionField: string }
>

const requestTimeoutMs = 30_000
const maxBatchSize = 64
const selectedModelSchema = z.enum(semanticEmbeddingModels)
const remoteFields = {
  remote_host: z.string().optional(),
  remote_model: z.string().optional(),
}
const tagsSchema = z.object({
  models: z.array(
    z.object({
      digest: z.string(),
      name: z.string(),
      size: z.number().int().nonnegative(),
      ...remoteFields,
    }),
  ),
})
const detailsSchema = z.object({
  capabilities: z.array(z.string()),
  model_info: z.record(z.string(), z.unknown()),
  ...remoteFields,
})
const embeddingsSchema = z.object({
  embeddings: z.array(z.array(z.number())),
  model: z.string(),
})

const modelUnavailable = () =>
  new Error('The selected local embedding model could not be verified.')
const invalidEmbedding = () =>
  new Error('Ollama returned an invalid embedding.')

type OllamaEmbeddingOptions = {
  readonly fetcher?: (url: URL, init: RequestInit) => Promise<Response>
  readonly getBaseUrl?: () => unknown
}

type OllamaPath = '/api/tags' | '/api/show' | '/api/embed'

const documentText = (
  model: SemanticEmbeddingModel,
  { title, domain, url }: SemanticEmbeddingDocument,
): string =>
  model === 'embeddinggemma:300m'
    ? `title: ${title} | text: ${domain}\n${url}`
    : `${title}\n${domain}\n${url}`

const queryText = (model: SemanticEmbeddingModel, query: string): string =>
  model === 'embeddinggemma:300m'
    ? `task: search result | query: ${query}`
    : `Instruct: Given a web search query, retrieve saved pages that match it.\nQuery: ${query}`

export const createOllamaEmbeddingProvider = (
  options: OllamaEmbeddingOptions = {},
): EmbeddingProvider => ({
  connect: async (selection, signal) => {
    signal.throwIfAborted()
    const parsedModel = selectedModelSchema.safeParse(selection)
    if (!parsedModel.success) {
      throw modelUnavailable()
    }
    const { data: model } = parsedModel
    const release = localReleases[model]
    const origin = resolveOllamaBaseUrl(await options.getBaseUrl?.())
    const request = async (
      path: OllamaPath,
      requestSignal: AbortSignal,
      body?: object,
    ): Promise<unknown> => {
      const bounded = AbortSignal.any([
        requestSignal,
        AbortSignal.timeout(requestTimeoutMs),
      ])
      bounded.throwIfAborted()
      const content: RequestInit =
        body === undefined
          ? {}
          : {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            }
      try {
        const fetcher = options.fetcher ?? globalThis.fetch
        const response = await fetcher(new URL(path, origin), {
          ...content,
          cache: 'no-store',
          credentials: 'omit',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
          signal: bounded,
        })
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }
        const result: unknown = await response.json()
        bounded.throwIfAborted()
        return result
      } catch {
        bounded.throwIfAborted()
        throw new Error('Ollama embedding request failed.')
      }
    }

    const list = tagsSchema.safeParse(await request('/api/tags', signal))
    const matches = list.success
      ? list.data.models.filter((entry) => entry.name === model)
      : []
    const [tag] = matches
    if (
      matches.length !== 1 ||
      tag?.digest !== release.digest ||
      tag.size === 0 ||
      tag.remote_host ||
      tag.remote_model
    ) {
      throw modelUnavailable()
    }

    // Ollama resolves digest references locally, even if a tag is replaced.
    const modelReference = `sha256:${release.digest}`
    const details = detailsSchema.safeParse(
      await request('/api/show', signal, { model: modelReference }),
    )
    if (
      !details.success ||
      !details.data.capabilities.includes('embedding') ||
      details.data.model_info[release.dimensionField] !== release.dimensions ||
      details.data.remote_host ||
      details.data.remote_model
    ) {
      throw modelUnavailable()
    }

    const embed = async (
      input: string[],
      requestSignal: AbortSignal,
    ): Promise<Float32Array[]> => {
      const result = embeddingsSchema.safeParse(
        await request('/api/embed', requestSignal, {
          model: modelReference,
          input,
          truncate: false,
        }),
      )
      if (
        !result.success ||
        result.data.model !== modelReference ||
        result.data.embeddings.length !== input.length
      ) {
        throw invalidEmbedding()
      }
      return result.data.embeddings.map((values) => {
        const vector = Float32Array.from(values)
        if (
          vector.length !== release.dimensions ||
          !vector.every(Number.isFinite) ||
          !vector.some(Boolean)
        ) {
          throw invalidEmbedding()
        }
        return vector
      })
    }

    return {
      identity: `${origin}/${modelReference}`,
      dimensions: release.dimensions,
      embedDocuments: async (documents, requestSignal) => {
        if (documents.length === 0 || documents.length > maxBatchSize) {
          throw new Error('Invalid Ollama embedding batch size.')
        }
        return embed(
          documents.map((document) => documentText(model, document)),
          requestSignal,
        )
      },
      embedQuery: async (query, requestSignal) => {
        const [embedding] = await embed(
          [queryText(model, query)],
          requestSignal,
        )
        if (!embedding) {
          throw invalidEmbedding()
        }
        return embedding
      },
    }
  },
})
