// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { AddDomainToParentCategoryUseCase } from '@/contexts/saved-tabs/application/use-cases/AddDomainToParentCategoryUseCase'
import type { DeleteParentCategoryUseCase } from '@/contexts/saved-tabs/application/use-cases/DeleteParentCategoryUseCase'
import type { RemoveDomainFromParentCategoryUseCase } from '@/contexts/saved-tabs/application/use-cases/RemoveDomainFromParentCategoryUseCase'
import type { RenameParentCategoryUseCase } from '@/contexts/saved-tabs/application/use-cases/RenameParentCategoryUseCase'
import type { ReorderTabGroupUrlsUseCase } from '@/contexts/saved-tabs/application/use-cases/ReorderTabGroupUrlsUseCase'
import type {
  SavedTabsParentCategoryDto as ParentCategory,
  SavedTabsTabGroupDto as TabGroup,
  SavedTabsUserSettingsDto as UserSettingsDto,
} from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import type { CategoryGroupProps } from '@/contexts/saved-tabs/presentation/types/SavedTabsComponentProps'

const { categoryGroupRootSpy } = vi.hoisted(() => ({
  categoryGroupRootSpy: vi.fn(),
}))

vi.mock('./category-group/CategoryGroupRoot', () => ({
  CategoryGroupRoot: ({
    children,
    ...props
  }: {
    children: React.ReactNode
  }) => {
    categoryGroupRootSpy(props)
    return <div data-testid='category-group-root'>{children}</div>
  },
}))

vi.mock('./category-group/CategoryGroupHeader', () => ({
  CategoryGroupHeader: ({ children }: { children: React.ReactNode }) => (
    <div data-testid='category-group-header'>{children}</div>
  ),
}))

vi.mock('./category-group/CategoryGroupControls', () => ({
  CategoryGroupCollapseControl: () => (
    <div data-testid='category-group-collapse-button' />
  ),
  CategoryGroupSortControl: () => (
    <div data-testid='category-group-sort-button' />
  ),
  CategoryGroupReorderControl: () => (
    <div data-testid='category-group-reorder-controls' />
  ),
}))

vi.mock('./category-group/CategoryGroupTitle', () => ({
  CategoryGroupTitle: () => <div data-testid='category-group-title' />,
}))

vi.mock('./category-group/CategoryGroupActions', () => ({
  CategoryGroupActions: () => <div data-testid='category-group-actions' />,
}))

vi.mock('./category-group/CategoryGroupContent', () => ({
  CategoryGroupContent: () => <div data-testid='category-group-content' />,
}))

import { CategoryGroup } from './CategoryGroup'

const defaultSettings: UserSettingsDto = {
  removeTabAfterOpen: true,
  removeTabAfterExternalDrop: true,
  focusExistingOpenTab: false,
  protectFavoriteFromAutoRemoval: true,
  excludePatterns: [],
  enableCategories: true,
  autoDeletePeriod: 'never',
  showRelativeSavedTime: false,
  showSavedTime: false,
  clickBehavior: 'saveSameDomainTabs',
  excludePinnedTabs: false,
  openUrlInBackground: true,
  openAllInNewWindow: false,
  confirmDeleteAll: false,
  confirmDeleteEach: false,
  colors: {},
}

const createProps = (
  overrides: Partial<CategoryGroupProps> = {},
): CategoryGroupProps => {
  const category: ParentCategory = {
    id: 'parent-1',
    name: 'Work',
    collections: ['group-1'].map((id, index) => ({
      id,
      domain: ['example.com'][index] ?? id,
    })),
  }
  const domains: TabGroup[] = [
    { id: 'group-1', domain: 'example.com', urls: [] },
  ]

  return {
    category,
    domains,
    handleOpenAllTabs: vi.fn(),
    handleDeleteGroup: vi.fn(),
    handleDeleteUrl: vi.fn(),
    handleDeleteVisibleUrls: vi.fn(),
    handleOpenTab: vi.fn(),
    handleUpdateUrls: vi.fn(),
    handleUpdateDomainsOrder: vi.fn(),
    handleMoveDomainToCategory: vi.fn(),
    handleDeleteCategory: vi.fn(),
    settings: defaultSettings,
    ...overrides,
  }
}

describe('CategoryGroup', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('CategoryGroupRoot に handlers とデフォルト値を渡し、構成要素を描画する', () => {
    const props = createProps()
    const renameParentCategoryUseCase = vi.fn<RenameParentCategoryUseCase>()
    const addDomainToParentCategory = vi.fn<AddDomainToParentCategoryUseCase>()
    const removeDomainFromParentCategory =
      vi.fn<RemoveDomainFromParentCategoryUseCase>()

    render(
      <CategoryGroup
        {...props}
        reorderTabGroupUrlsUseCase={vi.fn<ReorderTabGroupUrlsUseCase>()}
        renameParentCategoryUseCase={renameParentCategoryUseCase}
        categoryManagementModalDeps={{
          categoryAssignmentPort: {
            saveParentCategories: vi.fn(),
            saveTabGroups: vi.fn(),
          },
          getSavedTabsPageDataQuery: vi.fn(async () => ({
            tabGroups: [],
            parentCategories: [],
            userSettings: {} as UserSettingsDto,
          })),
        }}
        categoryManagementModalUseCases={{
          addDomainToParentCategory,
          removeDomainFromParentCategory,
          renameParentCategory: renameParentCategoryUseCase,
          deleteParentCategory: vi.fn<DeleteParentCategoryUseCase>(),
        }}
      />,
    )

    expect(categoryGroupRootSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        category: props.category,
        domains: props.domains,
        settings: props.settings,
        isCategoryReorderMode: false,
        searchQuery: '',
        handlers: expect.objectContaining({
          handleOpenAllTabs: props.handleOpenAllTabs,
          handleDeleteGroup: props.handleDeleteGroup,
          handleDeleteUrl: props.handleDeleteUrl,
          handleDeleteVisibleUrls: props.handleDeleteVisibleUrls,
          handleOpenTab: props.handleOpenTab,
          handleUpdateUrls: props.handleUpdateUrls,
          handleUpdateDomainsOrder: props.handleUpdateDomainsOrder,
          handleMoveDomainToCategory: props.handleMoveDomainToCategory,
          handleDeleteCategory: props.handleDeleteCategory,
        }),
      }),
    )

    expect(screen.getByTestId('category-group-root')).toBeTruthy()
    expect(screen.getByTestId('category-group-header')).toBeTruthy()
    expect(screen.getByTestId('category-group-collapse-button')).toBeTruthy()
    expect(screen.getByTestId('category-group-sort-button')).toBeTruthy()
    expect(screen.getByTestId('category-group-title')).toBeTruthy()
    expect(screen.getByTestId('category-group-reorder-controls')).toBeTruthy()
    expect(screen.getByTestId('category-group-actions')).toBeTruthy()
    expect(screen.getByTestId('category-group-content')).toBeTruthy()
  })

  it('isCategoryReorderMode と searchQuery の明示値を CategoryGroupRoot に渡す', () => {
    const renameParentCategoryUseCase = vi.fn<RenameParentCategoryUseCase>()
    const addDomainToParentCategory = vi.fn<AddDomainToParentCategoryUseCase>()
    const removeDomainFromParentCategory =
      vi.fn<RemoveDomainFromParentCategoryUseCase>()

    render(
      <CategoryGroup
        {...createProps({
          isCategoryReorderMode: true,
          searchQuery: 'example',
        })}
        reorderTabGroupUrlsUseCase={vi.fn<ReorderTabGroupUrlsUseCase>()}
        renameParentCategoryUseCase={renameParentCategoryUseCase}
        categoryManagementModalDeps={{
          categoryAssignmentPort: {
            saveParentCategories: vi.fn(),
            saveTabGroups: vi.fn(),
          },
          getSavedTabsPageDataQuery: vi.fn(async () => ({
            tabGroups: [],
            parentCategories: [],
            userSettings: {} as UserSettingsDto,
          })),
        }}
        categoryManagementModalUseCases={{
          addDomainToParentCategory,
          removeDomainFromParentCategory,
          renameParentCategory: renameParentCategoryUseCase,
          deleteParentCategory: vi.fn<DeleteParentCategoryUseCase>(),
        }}
      />,
    )

    expect(categoryGroupRootSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        isCategoryReorderMode: true,
        searchQuery: 'example',
      }),
    )
  })
})
