import { describe, expect, it } from 'vitest'

import { validateOrganizationProposal } from '@/contexts/ai-chat/domain/organizationProposal'
import type { SavedUrlRecord } from '@/contexts/ai-chat/domain/savedUrlQuery'

const record: SavedUrlRecord = {
  domain: 'example.com',
  id: 'url-1',
  parentCategories: [],
  projectCategories: [],
  savedAt: 1,
  savedInProjects: ['Project'],
  savedInTabGroups: [],
  subCategories: [],
  title: 'Example',
  url: 'https://example.com',
}

const catalog = {
  memberships: [{ projectId: 'project-1', urlId: 'url-1' }],
  projects: [
    {
      categories: [{ id: 'category-1', name: 'Category' }],
      id: 'project-1',
      name: 'Project',
    },
    { categories: [], id: 'project-2', name: 'Other' },
  ],
  revision: 1,
}

describe('validateOrganizationProposal', () => {
  it('正しい移動・分類・削除・作成提案を通す', () => {
    expect(() =>
      validateOrganizationProposal(
        {
          kind: 'move_urls',
          sourceProjectId: 'project-1',
          targetProjectId: 'project-2',
          urlIds: ['url-1'],
        },
        [record],
        catalog,
      ),
    ).not.toThrow()
    expect(() =>
      validateOrganizationProposal(
        {
          categoryId: 'category-1',
          kind: 'set_category',
          projectId: 'project-1',
          urlIds: ['url-1'],
        },
        [record],
        catalog,
      ),
    ).not.toThrow()
    expect(() =>
      validateOrganizationProposal(
        { kind: 'delete_urls', urlIds: ['url-1'] },
        [record],
        catalog,
      ),
    ).not.toThrow()
    expect(() =>
      validateOrganizationProposal(
        { kind: 'create_project', name: 'New Project' },
        [record],
        catalog,
      ),
    ).not.toThrow()
  })

  it('未承認・未知の対象や重複を拒否し、検証だけでは何も変更しない', () => {
    expect(() =>
      validateOrganizationProposal(
        { kind: 'create_project', name: 'project' },
        [record],
        catalog,
      ),
    ).toThrow('already exists')
    expect(() =>
      validateOrganizationProposal(
        { kind: 'delete_urls', urlIds: ['unknown'] },
        [record],
        catalog,
      ),
    ).toThrow('unknown saved URL ID')
    expect(() =>
      validateOrganizationProposal(
        {
          kind: 'move_urls',
          sourceProjectId: 'project-1',
          targetProjectId: 'project-1',
          urlIds: ['url-1'],
        },
        [record],
        catalog,
      ),
    ).toThrow('must be different')
    expect(() =>
      validateOrganizationProposal(
        {
          categoryId: 'missing',
          kind: 'set_category',
          projectId: 'project-1',
          urlIds: ['url-1'],
        },
        [record],
        catalog,
      ),
    ).toThrow('does not belong')
    expect(catalog.memberships).toHaveLength(1)
  })
})
