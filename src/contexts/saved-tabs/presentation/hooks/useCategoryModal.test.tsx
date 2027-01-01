import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { savedTabsDefaultUserSettings } from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDefaultsDto'
import type { GetSavedTabsPageDataQuery } from '@/contexts/saved-tabs/application/queries/GetSavedTabsPageDataQuery'
import { pressImeConfirmEnter } from '@/test/imeEvents'

import { useCategoryModal } from './useCategoryModal'

vi.mock('@/features/i18n/context/I18nProvider', () => {
  const t = (key: string) => key
  return { useI18n: () => ({ t }) }
})

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

type PageData = Awaited<ReturnType<GetSavedTabsPageDataQuery>>

describe('useCategoryModal', () => {
  it('古いカテゴリ読み込みが後から完了しても現在の選択を上書きしない', async () => {
    const older = Promise.withResolvers<PageData>()
    const newer = Promise.withResolvers<PageData>()
    const getSavedTabsPageDataQuery = vi
      .fn<GetSavedTabsPageDataQuery>()
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise)
    const { result, rerender } = renderHook(
      ({ tabGroups }) =>
        useCategoryModal({
          tabGroups,
          getSavedTabsPageDataQuery,
          createParentCategoryUseCase: vi.fn(),
          deleteParentCategoryUseCase: vi.fn(),
          assignDomainToCategoryUseCase: vi.fn(),
        }),
      { initialProps: { tabGroups: [] } },
    )
    rerender({ tabGroups: [] })
    const pageData = (id: string): PageData => ({
      parentCategories: [{ id, name: id, collections: [] }],
      tabGroups: [],
      userSettings: savedTabsDefaultUserSettings,
    })
    await act(async () => {
      newer.resolve(pageData('newer'))
      await newer.promise
    })
    expect(result.current.selection.selectedCategoryId).toBe('newer')
    await act(async () => {
      older.resolve(pageData('older'))
      await older.promise
    })
    expect(result.current.selection.selectedCategoryId).toBe('newer')
    expect(result.current.selection.categories.map(({ id }) => id)).toEqual([
      'newer',
    ])
  })

  it('作成直後は作成したカテゴリを保持し、別カテゴリへの切替でクリアする', async () => {
    const existing = { id: 'existing', name: 'existing', collections: [] }
    const created = { id: 'created', name: '仕事', collections: [] }
    const pageData: PageData = {
      parentCategories: [existing],
      tabGroups: [],
      userSettings: savedTabsDefaultUserSettings,
    }
    const getSavedTabsPageDataQuery = vi
      .fn<GetSavedTabsPageDataQuery>()
      .mockResolvedValue(pageData)
    const createParentCategoryUseCase = vi.fn(async () => ({
      all: [existing, created],
      category: created,
    }))
    const { result } = renderHook(
      ({ tabGroups }) =>
        useCategoryModal({
          tabGroups,
          getSavedTabsPageDataQuery,
          createParentCategoryUseCase,
          deleteParentCategoryUseCase: vi.fn(),
          assignDomainToCategoryUseCase: vi.fn(),
        }),
      { initialProps: { tabGroups: [] } },
    )
    await act(async () => {
      await Promise.resolve()
    })
    expect(result.current.create.justCreatedCategory).toBeNull()

    act(() => {
      result.current.create.handleCategoryNameChange({
        target: { value: '仕事' },
      } as React.ChangeEvent<HTMLInputElement>)
    })
    await act(async () => {
      await result.current.create.handleCreateCategory()
    })

    expect(result.current.create.justCreatedCategory).toEqual({
      id: 'created',
      name: '仕事',
    })
    expect(result.current.selection.selectedCategoryId).toBe('created')

    act(() => {
      result.current.selection.handleCategoryChange('existing')
    })
    expect(result.current.create.justCreatedCategory).toBeNull()
  })

  it('変換を確定する Enter では作成せず、確定後の Enter で作成する', async () => {
    const user = userEvent.setup()
    const created = { id: 'created', name: '仕事', collections: [] }
    const createParentCategoryUseCase = vi.fn(async () => ({
      all: [created],
      category: created,
    }))
    const params: Parameters<typeof useCategoryModal>[0] = {
      tabGroups: [],
      getSavedTabsPageDataQuery: async () => ({
        parentCategories: [],
        tabGroups: [],
        userSettings: savedTabsDefaultUserSettings,
      }),
      createParentCategoryUseCase,
      deleteParentCategoryUseCase: vi.fn(),
      assignDomainToCategoryUseCase: vi.fn(),
    }
    const CategoryNameInput = () => {
      const { create, isLoading } = useCategoryModal(params)
      return (
        <input
          disabled={isLoading}
          onChange={create.handleCategoryNameChange}
          onKeyDown={create.handleKeyDown}
          value={create.newCategoryName}
        />
      )
    }
    render(<CategoryNameInput />)
    const input = screen.getByRole('textbox')
    await waitFor(() => {
      expect(input).toBeEnabled()
    })
    await user.type(input, '仕事')

    pressImeConfirmEnter(input)
    expect(createParentCategoryUseCase).not.toHaveBeenCalled()

    await user.type(input, '{Enter}')
    await waitFor(() => {
      expect(createParentCategoryUseCase).toHaveBeenCalledOnce()
    })
  })

  it('keeps the selected parent when a domain update refreshes the modal', async () => {
    const pageData: PageData = {
      parentCategories: ['first', 'practice'].map((id) => ({
        id,
        name: id,
        collections: [],
      })),
      tabGroups: [],
      userSettings: savedTabsDefaultUserSettings,
    }
    const getSavedTabsPageDataQuery = vi
      .fn<GetSavedTabsPageDataQuery>()
      .mockResolvedValue(pageData)
    const { result, rerender } = renderHook(
      ({ tabGroups }) =>
        useCategoryModal({
          tabGroups,
          getSavedTabsPageDataQuery,
          createParentCategoryUseCase: vi.fn(),
          deleteParentCategoryUseCase: vi.fn(),
          assignDomainToCategoryUseCase: vi.fn(),
        }),
      { initialProps: { tabGroups: [] } },
    )
    await act(async () => {
      await Promise.resolve()
    })
    act(() => {
      result.current.selection.handleCategoryChange('practice')
    })
    expect(result.current.selection.selectedCategoryId).toBe('practice')
    rerender({ tabGroups: [] })
    await act(async () => {
      await Promise.resolve()
    })
    expect(result.current.selection.selectedCategoryId).toBe('practice')
  })
})
