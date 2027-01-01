// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { pressImeConfirmEnter } from '@/test/imeEvents'

const { useKeywordModalMock } = vi.hoisted(() => ({
  useKeywordModalMock: vi.fn(),
}))

vi.mock('./KeywordModalContext', () => ({
  useKeywordModal: useKeywordModalMock,
}))

vi.mock('@/features/i18n/context/I18nProvider', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}))

import { SubCategoryAddSection } from './SubCategoryAddSection'

describe('SubCategoryAddSection', () => {
  afterEach(cleanup)

  it('変換を確定する Enter では追加せず、確定後の Enter で追加する', async () => {
    const user = userEvent.setup()
    const handleAddSubCategory = vi.fn()
    useKeywordModalMock.mockReturnValue({
      state: {
        subcategory: {
          handleAddSubCategory,
          handleSubCategoryNameChange: vi.fn(),
          newSubCategory: '仕事',
          subCategoryNameError: null,
        },
      },
    })
    render(<SubCategoryAddSection />)
    const input = screen.getByRole('textbox')

    pressImeConfirmEnter(input)
    expect(handleAddSubCategory).not.toHaveBeenCalled()

    await user.type(input, '{Enter}')
    expect(handleAddSubCategory).toHaveBeenCalledOnce()
  })
})
