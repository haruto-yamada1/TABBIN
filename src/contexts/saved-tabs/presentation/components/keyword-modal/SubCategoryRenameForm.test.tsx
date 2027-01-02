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

import { SubCategoryRenameForm } from './SubCategoryRenameForm'

describe('SubCategoryRenameForm', () => {
  afterEach(cleanup)

  it('変換を確定する Enter では入力を続けられ、確定後の Enter で保存する', async () => {
    const user = userEvent.setup()
    const handleSaveRenaming = vi.fn()
    useKeywordModalMock.mockReturnValue({
      state: {
        rename: {
          categoryRenameError: null,
          handleCancelRenaming: vi.fn(),
          handleRenameCategoryNameChange: vi.fn(),
          handleSaveRenaming,
          isRenaming: true,
          newCategoryName: '仕事',
        },
        subcategory: { activeCategory: 'しごと' },
      },
    })
    render(<SubCategoryRenameForm />)
    const input = screen.getByRole('textbox')

    pressImeConfirmEnter(input)
    expect(handleSaveRenaming).not.toHaveBeenCalled()
    expect(input).toHaveFocus()

    await user.type(input, '{Enter}')
    expect(handleSaveRenaming).toHaveBeenCalledOnce()
  })
})
