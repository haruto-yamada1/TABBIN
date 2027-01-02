import { describe, expect, it } from 'vitest'

import { mergeRecordsByUrl } from './analyticsRecords'
import type { SavedTabsInsightRecord } from './analyticsRecords'

const record = (
  overrides: Partial<SavedTabsInsightRecord> = {},
): SavedTabsInsightRecord => ({
  domain: 'docs.example.com',
  id: 'url-1',
  parentCategories: [],
  projectCategories: [],
  savedAt: 1,
  savedInProjects: [],
  savedInTabGroups: [],
  subCategories: [],
  title: 'Docs',
  url: 'https://docs.example.com/a',
  ...overrides,
})

describe('mergeRecordsByUrl', () => {
  it('同じ URL の行を先頭の行へまとめ、所属を重複なく足し合わせる', () => {
    const domainEvent = record({
      parentCategories: ['Work'],
      savedInTabGroups: ['docs.example.com'],
      subCategories: ['Docs'],
    })
    const customEvents = ['Research', 'Archive'].map((project) =>
      record({
        projectCategories: ['Reading'],
        savedAt: 2,
        savedInProjects: [project],
      }),
    )

    expect(mergeRecordsByUrl([domainEvent, ...customEvents])).toEqual([
      record({
        parentCategories: ['Work'],
        projectCategories: ['Reading'],
        savedInProjects: ['Research', 'Archive'],
        savedInTabGroups: ['docs.example.com'],
        subCategories: ['Docs'],
      }),
    ])
    expect(domainEvent.savedInProjects).toEqual([])
  })

  it('別の URL は最初に現れた順で残す', () => {
    const other = record({ id: 'url-2', url: 'https://docs.example.com/b' })

    expect(
      mergeRecordsByUrl([other, record(), other]).map(({ id }) => id),
    ).toEqual(['url-2', 'url-1'])
  })
})
