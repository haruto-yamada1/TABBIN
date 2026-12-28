import { describe, expect, it, vi } from 'vitest'

import {
  createAnalyticsPresentationQuery,
  getDefaultAnalyticsQuery,
} from './analyticsPresentationQuery'
import type { SavedTabsInsightRecord } from './analyticsPresentationQuery'

describe('Analytics calendar boundary', () => {
  it('uses one clock snapshot and the selected zone for both filtering and grouping', () => {
    const clock = vi.fn(() => ({ now: 123, timeZone: 'Asia/Tokyo' }))
    const calendar = {
      getLocalDateKey: vi.fn(() => '2026-03-01'),
      getLocalMonthKey: vi.fn(() => '2026-03'),
      getLocalWeekStartKey: vi.fn(() => '2026-02-23'),
      isTimestampInLocalDateRange: vi.fn(() => true),
    }
    const presentation = createAnalyticsPresentationQuery(clock, calendar)
    const record: SavedTabsInsightRecord = {
      id: '1',
      domain: 'example.org',
      title: 'example',
      url: 'https://example.org',
      savedAt: 123,
      parentCategories: [],
      projectCategories: [],
      savedInProjects: [],
      savedInTabGroups: ['Test'],
      subCategories: [],
    }
    const query = {
      ...getDefaultAnalyticsQuery(),
      customDateRange: { from: '2026-03-01', to: '2026-03-01' },
    }
    const result = presentation.generateAnalyticsResult(
      [record],
      {
        ...query,
        groupBy: 'timeRecent',
        timeBucket: 'month',
        timeRange: 'custom',
      },
      { timeZone: ' UTC ' },
    )
    expect(result.filteredRecordCount).toBe(1)
    expect(clock).toHaveBeenCalledTimes(1)
    expect(calendar.isTimestampInLocalDateRange).toHaveBeenCalledWith(
      123,
      '2026-03-01',
      '2026-03-01',
      'UTC',
    )
    expect(calendar.getLocalMonthKey).toHaveBeenCalledWith(123, 'UTC')
    presentation.generateAnalyticsResult(
      [record],
      { ...query, groupBy: 'timeRecent', timeBucket: 'week' },
      { timeZone: ' ' },
    )
    expect(calendar.getLocalWeekStartKey).toHaveBeenCalledWith(
      123,
      'Asia/Tokyo',
    )
    expect(presentation.getLabelsForGroup(record, 'timeRecent')).toEqual([
      '2026-03-01',
    ])
    expect(calendar.getLocalDateKey).toHaveBeenCalledWith(123, 'Asia/Tokyo')
  })
})
