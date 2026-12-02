import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import { SavedTabsDomainError } from '@/contexts/saved-tabs/domain/errors/SavedTabsDomainError'
import { fastCheckParameters } from '@/test/arbitraries/persistence/fastCheckParameters'

import {
  normalizeCollectionCategories,
  normalizeCollectionMemberships,
} from './normalizeCollectionMemberships'

const ids = fc.uniqueArray(fc.uuid(), { minLength: 1, maxLength: 30 })
const membership = (urlId: string, sortOrder: number) => ({
  collectionId: 'collection',
  urlId,
  addedAt: 10,
  updatedAt: 11,
  sortOrder,
  categoryId: 'category',
  addedAtProvenance: 'legacy-fallback' as const,
  notes: 'note',
})

describe('collection aggregate invariants', () => {
  it.each(['TabGroup', 'CustomProject'] as const)(
    'preserves ordered unique membership data for %s',
    (kind) => {
      fc.assert(
        fc.property(ids, (values) => {
          const input = values.map(membership)
          const output = normalizeCollectionMemberships(
            kind,
            'collection',
            input,
          )
          expect(output).toStrictEqual(input)
          expect(output).not.toBe(input)
          for (const [index, value] of output.entries()) {
            expect(value).not.toBe(input[index])
          }
          const first = input[0]
          if (first === undefined) {
            throw new Error('generator produced no memberships')
          }
          expect(() =>
            normalizeCollectionMemberships(kind, 'collection', [
              ...input,
              first,
            ]),
          ).toThrow(SavedTabsDomainError)
          expect(() =>
            normalizeCollectionMemberships(kind, 'collection', [
              { ...first, collectionId: 'other' },
            ]),
          ).toThrow(SavedTabsDomainError)
          expect(() =>
            normalizeCollectionMemberships(kind, 'collection', [
              { ...first, sortOrder: 0.5 },
            ]),
          ).toThrow(SavedTabsDomainError)
        }),
        fastCheckParameters,
      )
    },
  )

  it.each(['TabGroup', 'CustomProject'] as const)(
    'validates category ownership and references for %s',
    (kind) => {
      fc.assert(
        fc.property(fc.array(fc.string(), { maxLength: 10 }), (keywords) => {
          const category = {
            id: 'category',
            collectionId: 'collection',
            name: 'Docs',
            keywords,
            sortOrder: 0,
            createdAt: 1,
            updatedAt: 2,
          }
          const members = [membership('url', 0)]
          const output = normalizeCollectionCategories(
            kind,
            'collection',
            [category],
            members,
          )
          expect(output).toStrictEqual([category])
          expect(output[0]?.keywords).not.toBe(keywords)
          expect(() =>
            normalizeCollectionCategories(kind, 'collection', [], members),
          ).toThrow(SavedTabsDomainError)
          expect(() =>
            normalizeCollectionCategories(
              kind,
              'collection',
              [category, category],
              members,
            ),
          ).toThrow(SavedTabsDomainError)
          expect(() =>
            normalizeCollectionCategories(
              kind,
              'collection',
              [{ ...category, collectionId: 'other' }],
              members,
            ),
          ).toThrow(SavedTabsDomainError)
        }),
        fastCheckParameters,
      )
    },
  )
})
