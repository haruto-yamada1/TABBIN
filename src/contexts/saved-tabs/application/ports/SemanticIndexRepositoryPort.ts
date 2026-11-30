import type { SemanticEmbeddingModel } from './EmbeddingProviderPort'

export type SemanticIndexSettings = Readonly<{
  enabled: boolean
  model: SemanticEmbeddingModel
}>

export type SemanticIndexState = Readonly<{
  settings: SemanticIndexSettings
  generation: string
  identity: string | null
  dimensions: number | null
  phase: 'idle' | 'building' | 'stopped' | 'ready'
  indexed: number
  total: number
  bytes: number
}>

export type SemanticIndexEntry = Readonly<{
  id: string
  hash: string
  vector: Float32Array
}>

export type SemanticIndexBuild = Readonly<{
  state: SemanticIndexState
  existingIds: ReadonlySet<string>
}>

export type SemanticIndexRepository = {
  readonly subscribe: (listener: () => void) => () => void
  readonly readState: () => Promise<SemanticIndexState>
  readonly configure: (
    settings: SemanticIndexSettings,
  ) => Promise<SemanticIndexState>
  readonly begin: (
    expectedGeneration: string,
    modelSpec: Readonly<{
      model: SemanticEmbeddingModel
      identity: string
      dimensions: number
    }>,
    hashes: ReadonlyMap<string, string>,
  ) => Promise<SemanticIndexBuild | null>
  readonly write: (
    generation: string,
    entries: readonly SemanticIndexEntry[],
  ) => Promise<SemanticIndexState | null>
  readonly finish: (generation: string) => Promise<SemanticIndexState | null>
  readonly stop: (generation?: string) => Promise<SemanticIndexState>
  readonly clear: () => Promise<SemanticIndexState>
  readonly reconcile: (
    hashes: ReadonlyMap<string, string>,
  ) => Promise<SemanticIndexState>
  readonly readEntries: (
    generation: string,
  ) => Promise<SemanticIndexEntry[] | null>
}
