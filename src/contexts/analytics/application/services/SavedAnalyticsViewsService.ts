import type { AnalyticsViewsDataPlane } from '@/contexts/analytics/application/ports/AnalyticsReadPorts'
import {
  normalizeAnalyticsQuery,
  parseAnalyticsQuery,
} from '@/contexts/analytics/domain/analytics'
import type { AnalyticsQuery } from '@/contexts/analytics/domain/analytics'

export type SavedAnalyticsView = {
  createdAt: number
  id: string
  name: string
  query: AnalyticsQuery
  updatedAt: number
}

const isJsonRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const parseSavedAnalyticsView = (value: unknown): SavedAnalyticsView | null => {
  if (
    !isJsonRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.name !== 'string' ||
    typeof value.createdAt !== 'number' ||
    typeof value.updatedAt !== 'number'
  ) {
    return null
  }
  const query = parseAnalyticsQuery(value.query)
  return query
    ? {
        createdAt: value.createdAt,
        id: value.id,
        name: value.name,
        query,
        updatedAt: value.updatedAt,
      }
    : null
}

/** clockとIDを境界で生成し、業務モデルに注入する。 */
export const createSavedAnalyticsViewWithIdentity = ({
  name,
  now,
  query,
  id,
}: {
  name: string
  now: number
  query: AnalyticsQuery
  id: string
}): SavedAnalyticsView => ({
  createdAt: now,
  id,
  name,
  query: normalizeAnalyticsQuery(query),
  updatedAt: now,
})

export const createSavedAnalyticsViewsService = (
  dataPlane: AnalyticsViewsDataPlane,
) => {
  const load = async (): Promise<SavedAnalyticsView[]> => {
    const rawViews = await dataPlane.readValues()
    return rawViews.flatMap((item): SavedAnalyticsView[] => {
      const parsed = parseSavedAnalyticsView(item)
      return parsed ? [parsed] : []
    })
  }
  const save = async (views: SavedAnalyticsView[]): Promise<void> => {
    await dataPlane.replaceValues(
      views.map((view) => ({
        ...view,
        query: normalizeAnalyticsQuery(view.query),
      })),
    )
  }
  const remove = async (viewId: string): Promise<void> => {
    const currentViews = await load()
    await save(currentViews.filter((view) => view.id !== viewId))
  }
  return { load, save, remove }
}
