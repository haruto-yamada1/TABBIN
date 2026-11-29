export const semanticEmbeddingModels = [
  'embeddinggemma:300m',
  'qwen3-embedding:0.6b',
] as const

export type SemanticEmbeddingModel = (typeof semanticEmbeddingModels)[number]

export type SemanticEmbeddingDocument = Readonly<{
  title: string
  url: string
  domain: string
}>

export type EmbeddingSession = {
  readonly identity: string
  readonly dimensions: number
  readonly embedDocuments: (
    documents: readonly SemanticEmbeddingDocument[],
    signal: AbortSignal,
  ) => Promise<Float32Array[]>
  readonly embedQuery: (
    query: string,
    signal: AbortSignal,
  ) => Promise<Float32Array>
}

export type EmbeddingProvider = {
  readonly connect: (
    model: SemanticEmbeddingModel,
    signal: AbortSignal,
  ) => Promise<EmbeddingSession>
}
