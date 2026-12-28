import type { AnalyticsViewsDataPlane } from '@/contexts/analytics/application/ports/AnalyticsReadPorts'
import type { JsonValue } from '@/lib/persistence/jsonValue'
import { isJsonValue } from '@/lib/persistence/jsonValue'

type PersistenceJsonRecord = {
  readonly id: string
  readonly updatedAt: number
  readonly value: JsonValue
}

type AnalyticsSnapshotReader = {
  readonly readConsistentSnapshot: () => Promise<{
    readonly analyticsViews: readonly PersistenceJsonRecord[]
    readonly revision: number
  }>
}
type AnalyticsWriter = {
  readonly commit: (
    plan: {
      readonly analyticsViews: {
        readonly put?: readonly PersistenceJsonRecord[]
        readonly delete?: readonly string[]
      }
    },
    options: { readonly expectedRevision: number },
  ) => Promise<unknown>
}
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const toPersistenceRecord = (value: unknown): PersistenceJsonRecord => {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.updatedAt !== 'number' ||
    !Number.isFinite(value.updatedAt) ||
    !isJsonValue(value)
  ) {
    throw new TypeError('Analytics view is not a valid persistence record.')
  }
  return {
    id: value.id,
    updatedAt: value.updatedAt,
    value,
  }
}

export const createIndexedDbAnalyticsViewsDataPlane = ({
  reader,
  unitOfWork,
}: {
  reader: AnalyticsSnapshotReader
  unitOfWork: AnalyticsWriter
}): AnalyticsViewsDataPlane => ({
  readValues: async () => {
    const snapshot = await reader.readConsistentSnapshot()
    return snapshot.analyticsViews.map(({ value }) => value)
  },
  changeValues: async ({ put: values = [], delete: requested = [] }) => {
    const snapshot = await reader.readConsistentSnapshot()
    const next = values.map(toPersistenceRecord)
    const nextIds = new Set(next.map(({ id }) => id))
    if (
      nextIds.size !== next.length ||
      requested.some((id) => nextIds.has(id))
    ) {
      throw new TypeError('Analytics view IDs must be unique.')
    }
    const currentById = new Map(
      snapshot.analyticsViews.map((record) => [record.id, record]),
    )
    const deleted = [...new Set(requested)].filter((id) => currentById.has(id))
    const put = next.filter((record) => {
      const current = currentById.get(record.id)
      return (
        current === undefined ||
        JSON.stringify(current) !== JSON.stringify(record)
      )
    })
    if (deleted.length === 0 && put.length === 0) {
      return
    }
    await unitOfWork.commit(
      {
        analyticsViews: {
          ...(deleted.length > 0 ? { delete: deleted } : {}),
          ...(put.length > 0 ? { put } : {}),
        },
      },
      { expectedRevision: snapshot.revision },
    )
  },
})
