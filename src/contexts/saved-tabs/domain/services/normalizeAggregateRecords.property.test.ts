import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import { createParentCategory } from '@/contexts/saved-tabs/domain/entities/ParentCategory'
import type { PersistenceV2Url } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { createUrlRecord } from '@/contexts/saved-tabs/domain/entities/UrlRecord'
import type { UrlRecord } from '@/contexts/saved-tabs/domain/entities/UrlRecord'
import { SavedTabsDomainError } from '@/contexts/saved-tabs/domain/errors/SavedTabsDomainError'
import { fastCheckParameters } from '@/test/arbitraries/persistence/fastCheckParameters'

import {
  normalizeParentCategories,
  normalizePersistenceUrls,
  normalizeUrlRecords,
} from './normalizeAggregateRecords'

const uniqueIds = fc.uniqueArray(fc.uuid(), { minLength: 1, maxLength: 20 })

const rawUrl = (id: string, index: number): PersistenceV2Url => ({
  favIconUrl: 'https://example.com/favicon.ico',
  firstSavedAt: 10,
  firstSavedAtProvenance: 'legacy-fallback',
  id,
  isFavorite: index % 2 === 0,
  lastSavedAt: 20,
  lastSavedAtProvenance: 'exact',
  normalizedUrl: `https://example.com/${index}`,
  title: `title-${index}`,
  updatedAt: 30,
  url: `https://EXAMPLE.com/${index}`,
})

describe('standalone aggregate invariants', () => {
  it('preserves valid UrlRecords and rejects duplicate IDs', () => {
    fc.assert(
      fc.property(uniqueIds, (ids) => {
        const records = ids.map((id, index) =>
          createUrlRecord({
            id,
            savedAt: 100 + index,
            title: `title-${index}`,
            url: `https://example.com/${index}`,
          }),
        )
        const output = normalizeUrlRecords(records)
        expect(output).toStrictEqual(records)
        expect(output).not.toBe(records)
        const first = records[0]
        if (first === undefined) {
          throw new Error('generator produced no records')
        }
        expect(() => normalizeUrlRecords([...records, first])).toThrow(
          SavedTabsDomainError,
        )
      }),
      fastCheckParameters,
    )
  })

  it('rejects UrlRecords whose fields bypassed the factory via a cast', () => {
    const valid = createUrlRecord({
      id: 'record-1',
      savedAt: 100,
      title: 'title',
      url: 'https://example.com/',
    })
    const invalidUrl = { ...valid, url: 'not a url' } as unknown as UrlRecord
    const invalidId = { ...valid, id: ' ' } as unknown as UrlRecord
    const invalidSavedAt = {
      ...valid,
      savedAt: -1,
    } as unknown as UrlRecord
    expect(() => normalizeUrlRecords([invalidUrl])).toThrow(
      SavedTabsDomainError,
    )
    expect(() => normalizeUrlRecords([invalidId])).toThrow(SavedTabsDomainError)
    expect(() => normalizeUrlRecords([invalidSavedAt])).toThrow(
      SavedTabsDomainError,
    )
  })

  it('preserves raw URL provenance and metadata and rejects invalid raw records', () => {
    fc.assert(
      fc.property(uniqueIds, (ids) => {
        const records = ids.map(rawUrl)
        const output = normalizePersistenceUrls(records)
        expect(output).toStrictEqual(records)
        for (const [index, value] of output.entries()) {
          expect(value).not.toBe(records[index])
        }
        const first = records[0]
        if (first === undefined) {
          throw new Error('generator produced no records')
        }
        expect(() => normalizePersistenceUrls([...records, first])).toThrow(
          SavedTabsDomainError,
        )
        expect(() =>
          normalizePersistenceUrls([{ ...first, firstSavedAt: 21 }]),
        ).toThrow(SavedTabsDomainError)
        expect(() =>
          normalizePersistenceUrls([
            {
              ...first,
              firstSavedAtProvenance: 'unknown' as never,
            },
          ]),
        ).toThrow(SavedTabsDomainError)
        expect(() => normalizePersistenceUrls([{ ...first, url: '' }])).toThrow(
          SavedTabsDomainError,
        )
        expect(() =>
          normalizePersistenceUrls([{ ...first, lastSavedAt: 1.5 }]),
        ).toThrow(SavedTabsDomainError)
      }),
      fastCheckParameters,
    )
  })

  it('preserves disjoint ParentCategories and rejects ownership conflicts', () => {
    fc.assert(
      fc.property(uniqueIds, (ids) => {
        const categories = ids.map((id, index) =>
          createParentCategory({
            collections: [
              { domain: `example-${index}.com`, id: `group-${index}` },
            ],
            id: `category-${index}-${id}`,
            name: `Category ${index}`,
          }),
        )
        const output = normalizeParentCategories(categories)
        expect(output).toStrictEqual(categories)
        const first = categories[0]
        if (first === undefined) {
          throw new Error('generator produced no categories')
        }
        expect(() => normalizeParentCategories([...categories, first])).toThrow(
          SavedTabsDomainError,
        )
        const conflicting = createParentCategory({
          collections: [{ domain: 'example-0.com', id: 'group-0' }],
          id: 'category-other',
          name: 'Other',
        })
        expect(() => normalizeParentCategories([first, conflicting])).toThrow(
          SavedTabsDomainError,
        )
      }),
      fastCheckParameters,
    )
  })
})
