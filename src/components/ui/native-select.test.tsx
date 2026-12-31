// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { NativeSelect } from './native-select'

describe('NativeSelect', () => {
  afterEach(() => {
    cleanup()
  })

  it('select に矢印用の余白を確保し、装飾アイコンを重ねる', () => {
    const { container } = render(
      <NativeSelect
        aria-label='Sort'
        wrapperClassName='custom-wrapper'
        defaultValue='oldest'
      >
        <option value='oldest'>Oldest</option>
        <option value='newest'>Newest</option>
      </NativeSelect>,
    )

    const select = screen.getByRole('combobox', { name: 'Sort' })
    expect(select.className).toContain('appearance-none')
    expect(select.className).toContain('pr-9')
    expect(container.firstElementChild?.className).toContain('relative')
    expect(container.firstElementChild?.className).toContain('custom-wrapper')

    const icon = container.querySelector('svg')
    expect(icon).not.toBeNull()
    expect(icon).toHaveAttribute('aria-hidden', 'true')
    expect(icon?.getAttribute('class')).toContain('pointer-events-none')
    expect(icon?.getAttribute('class')).toContain('right-3')
    expect(icon?.getAttribute('class')).toContain('text-muted-foreground')
  })

  it('値の変更を親へ通知する', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <NativeSelect aria-label='Sort' defaultValue='oldest' onChange={onChange}>
        <option value='oldest'>Oldest</option>
        <option value='newest'>Newest</option>
      </NativeSelect>,
    )

    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Sort' }),
      'newest',
    )

    expect(onChange).toHaveBeenCalledTimes(1)
  })
})
