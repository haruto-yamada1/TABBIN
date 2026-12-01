import { describe, expect, it, vi } from 'vitest'
import { createLoadAnalyticsRecordsQuery } from './loadAnalyticsRecords'
import type { SavedTabsAnalyticsRecord } from '../../domain/analyticsRecords'

describe('Analytics read query', () => {
  it('uses only projection and settings, filtering excluded URLs', async () => {
    const record: SavedTabsAnalyticsRecord = { id: 'url', url: 'https://example.com/', title: 'Example', domain: 'example.com', savedAt: 1, parentCategories: [], projectCategories: [], savedInProjects: [], savedInTabGroups: [], subCategories: [], eventId: 'url:first', metric: 'first-saved', timestampAccuracy: 'exact' }
    const readRecords = vi.fn(async () => [record])
    const readSettings = vi.fn(async () => ({ excludePatterns: ['example.com'] }))
    await expect(createLoadAnalyticsRecordsQuery({ readRecords, readSettings })()).resolves.toEqual([])
    expect(readRecords).toHaveBeenCalledOnce()
    expect(readSettings).toHaveBeenCalledOnce()
  })
})
