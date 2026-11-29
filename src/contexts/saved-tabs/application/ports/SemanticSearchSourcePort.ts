import type { PersistenceV2InitialProjection } from './PersistenceV2QueryPort'

export type SemanticSearchSourcePort = {
  readonly read: () => Promise<PersistenceV2InitialProjection>
  readonly commitIfCurrent: <Value>(
    revision: number,
    action: () => Promise<Value>,
  ) => Promise<Value | undefined>
}
