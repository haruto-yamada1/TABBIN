import { assert, describe, expect, it, vi } from 'vitest'

import { savedTabsDefaultUserSettings } from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDefaultsDto'
import type { SavedTabsDisplayTabGroupDto } from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDto'
import { editGroupCategories } from '@/contexts/saved-tabs/application/use-cases/EditGroupCategoriesUseCase'
import {
  toTabGroupFromViewModel as fromEditableTabGroup,
  toSavedTabsTabGroupViewModel as toEditableTabGroup,
} from '@/contexts/saved-tabs/presentation/mappers/SavedTabsCompatibilityViewModelMapper'

const setup = () => {
  const source = fromEditableTabGroup({
    id: 'g',
    domain: 'example.org',
    subCategories: ['Reading', 'Work'],
    categoryKeywords: [{ categoryName: 'Reading', keywords: ['old'] }],
    subCategoryOrder: ['Reading', 'Work'],
    memberships: [
      { urlId: 'one', notes: 'keep', category: 'Reading' },
      { urlId: 'two', category: 'Work' },
    ],
  })
  const other = fromEditableTabGroup({ id: 'other', domain: 'other.org' })
  const saveTabGroups = vi.fn(
    async (_groups: readonly SavedTabsDisplayTabGroupDto[]) => {},
  )
  const deps = {
    categoryAssignmentPort: { saveTabGroups },
    getSavedTabsPageDataQuery: async () => ({
      tabGroups: [source, other],
      parentCategories: [],
      userSettings: savedTabsDefaultUserSettings,
    }),
  }
  return { source, other, deps, saveTabGroups }
}

describe('category edits', () => {
  it('renames the membership and its keyword together while preserving the note', async () => {
    const { source, other, deps, saveTabGroups } = setup()
    await editGroupCategories(deps, 'g', {
      kind: 'rename',
      previous: 'Reading',
      name: 'Books',
    })
    const groups = saveTabGroups.mock.calls[0]?.[0]
    assert.isDefined(groups)
    const group = groups[0]
    assert.isDefined(group)
    expect(group.memberships).toStrictEqual(source.memberships)
    expect(group.collectionCategories[0]?.id).toBe(
      source.collectionCategories[0]?.id,
    )
    const edited = toEditableTabGroup(group)
    expect(edited.memberships).toEqual([
      { urlId: 'one', notes: 'keep', category: 'Books' },
      { urlId: 'two', category: 'Work' },
    ])
    expect(edited.subCategories).toEqual(['Books', 'Work'])
    expect(edited.categoryKeywords).toContainEqual({
      categoryName: 'Books',
      keywords: ['old'],
    })
    expect(groups[1]).toBe(other)
    expect(toEditableTabGroup(source).subCategories).toEqual([
      'Reading',
      'Work',
    ])
  })

  it('keeps manual and still-matching assignments and notes on keyword removal', async () => {
    const { deps, saveTabGroups, source } = setup()
    const groups = fromEditableTabGroup({
      ...toEditableTabGroup(source),
      categoryKeywords: [
        { categoryName: 'Reading', keywords: ['Alpha', 'Beta', 'Gamma'] },
      ],
      memberships: [
        { urlId: 'manual', category: 'Reading', notes: 'keep' },
        { urlId: 'matched', category: 'Reading' },
      ],
      urls: [
        {
          id: 'manual',
          title: 'Manual',
          url: 'https://example.org/1',
          subCategory: 'Reading',
        },
        {
          id: 'matched',
          title: 'Beta',
          url: 'https://example.org/2',
          subCategory: 'Reading',
        },
      ],
    })
    await editGroupCategories(
      {
        ...deps,
        getSavedTabsPageDataQuery: async () => ({
          ...(await deps.getSavedTabsPageDataQuery()),
          tabGroups: [groups],
        }),
      },
      'g',
      { kind: 'removeKeyword', name: 'Reading', keyword: 'Alpha' },
    )
    const group = saveTabGroups.mock.calls[0]?.[0][0]
    assert.isDefined(group)
    expect(group.memberships).toStrictEqual(groups.memberships)
    expect(group.resolvedUrls).toStrictEqual(groups.resolvedUrls)
    // Gamma was added from a different view after the dialog opened.
    expect(group.collectionCategories[0]?.keywords).toEqual(['Beta', 'Gamma'])
  })

  it.each(['uncategorized', '__uncategorized', ' __uncategorized ', 'Work'])(
    'rejects conflicting names before writing: %s',
    async (name) => {
      const { deps, saveTabGroups } = setup()
      await expect(
        editGroupCategories(deps, 'g', {
          kind: 'rename',
          previous: 'Reading',
          name,
        }),
      ).rejects.toThrow(/Reserved|already exists/)
      await expect(
        editGroupCategories(deps, 'g', { kind: 'add', name }),
      ).rejects.toThrow(/Reserved|already exists/)
      expect(saveTabGroups).not.toHaveBeenCalled()
    },
  )

  it.each(['uncategorized', '__uncategorized', 'Work', ''])(
    'does not discard a legacy category named %s',
    async (name) => {
      const { deps, saveTabGroups, source } = setup()
      const existing = {
        ...source,
        collectionCategories: source.collectionCategories.map(
          (category, index) => (index === 0 ? { ...category, name } : category),
        ),
      }
      const before = structuredClone(existing)
      const read = async () => ({
        ...(await deps.getSavedTabsPageDataQuery()),
        tabGroups: [existing],
      })
      await expect(
        editGroupCategories({ ...deps, getSavedTabsPageDataQuery: read }, 'g', {
          kind: 'add',
          name: 'Other',
        }),
      ).rejects.toThrow('Existing category conflicts')
      expect(saveTabGroups).not.toHaveBeenCalled()
      expect(existing).toStrictEqual(before)
    },
  )

  it('drops an obsolete reorder after the asynchronous read', async () => {
    const { deps, saveTabGroups } = setup()
    await editGroupCategories(deps, 'g', {
      kind: 'reorder',
      regularOrder: [],
      allOrder: [],
      cancelled: () => true,
    })
    expect(saveTabGroups).not.toHaveBeenCalled()
  })
})
