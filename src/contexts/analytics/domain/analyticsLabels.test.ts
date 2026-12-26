import { describe, expect, it } from 'vitest'

import { DEFAULT_ANALYTICS_MESSAGES } from './analyticsDefaults'
import { getLabelsForGroup, getSingleSeriesTitle } from './analyticsLabels'

describe('legacy analytics group labels', () => {
  const labels = getLabelsForGroup({
    calendar: {
      getLocalDateKey: () => '2026-03-01',
      getLocalMonthKey: () => '2026-03',
      getLocalWeekStartKey: () => '2026-02-23',
      isTimestampInLocalDateRange: () => true,
    },
    timeZone: 'UTC',
  })
  const record = {
    id: 'saved',
    domain: 'example.org',
    title: 'Saved',
    url: 'https://example.org',
    savedAt: 1,
    savedInProjects: ['Project'],
    savedInTabGroups: ['Domain group'],
    projectCategories: ['Planning'],
    subCategories: ['Reading'],
    parentCategories: ['Research'],
  }

  it('separates project and domain category names when the same URL belongs to both', () => {
    expect(labels(record, 'project')).toEqual(['Project'])
    expect(labels(record, 'projectCategory')).toEqual(['Planning'])
    expect(labels(record, 'subCategory')).toEqual(['Reading'])
    expect(
      labels({ ...record, subCategories: [] }, 'subCategory', 'No category'),
    ).toEqual(['No category'])
    expect(
      labels(
        { ...record, parentCategories: [] },
        'parentCategory',
        'No parent',
      ),
    ).toEqual(['No parent'])
  })

  it('keeps distinct titles for old saved views after the collection migration', () => {
    const messages = {
      ...DEFAULT_ANALYTICS_MESSAGES,
      chartSavedCountByProject: 'Projects',
      chartSavedCountByProjectCategory: 'Project categories',
      chartSavedCountBySubCategory: 'Domain categories',
    }
    expect(getSingleSeriesTitle('project', messages)).toBe('Projects')
    expect(getSingleSeriesTitle('projectCategory', messages)).toBe(
      'Project categories',
    )
    expect(getSingleSeriesTitle('subCategory', messages)).toBe(
      'Domain categories',
    )
  })
})
