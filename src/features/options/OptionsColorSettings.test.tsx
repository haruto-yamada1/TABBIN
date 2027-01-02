// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { UserSettings } from '@/contexts/settings/public-api'

vi.mock('@/components/ThemeProvider', () => ({
  useTheme: () => ({ theme: 'light' }),
}))

vi.mock('@/features/i18n/context/I18nProvider', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}))

import { OptionsColorSettings } from './OptionsColorSettings'

/** 実際の画面と同じく、保存が終わってから保存済みの色が入れ替わる。 */
const createDelayedSave = () => {
  const pending: (() => void)[] = []
  const save = vi.fn()
  const finishAll = () => {
    for (const finish of pending.splice(0)) {
      finish()
    }
  }
  return { finishAll, pending, save }
}

const Harness = ({
  delayed,
}: {
  delayed: ReturnType<typeof createDelayedSave>
}) => {
  const [colors, setColors] = useState<NonNullable<UserSettings['colors']>>({
    background: '#123456',
  })

  return (
    <>
      <button
        type='button'
        onClick={() => {
          setColors({ background: '#000000' })
        }}
      >
        external change
      </button>
      <OptionsColorSettings
        colors={colors}
        onApplyPreset={vi.fn()}
        onColorChange={async (key, value) => {
          delayed.save(key, value)
          return new Promise<boolean>((resolve) => {
            delayed.pending.push(() => {
              setColors((current) => ({ ...current, [key]: value }))
              resolve(true)
            })
          })
        }}
        onResetColors={vi.fn()}
        sectionId='colors'
      />
    </>
  )
}

const renderBackgroundInput = () => {
  const delayed = createDelayedSave()
  render(<Harness delayed={delayed} />)
  const input = screen.getByRole<HTMLInputElement>('textbox', {
    hidden: true,
    name: 'options.color.background options.color.hexLabel',
  })
  const picker = screen.getByTestId<HTMLInputElement>('color-picker-background')
  return { delayed, input, picker }
}

describe('OptionsColorSettings の色コード入力', () => {
  afterEach(() => {
    cleanup()
  })

  it('保存を待たずに続けて入力しても文字が抜けない', async () => {
    const user = userEvent.setup()
    const { delayed, input } = renderBackgroundInput()

    await user.clear(input)
    await user.type(input, '#abcdef')

    expect(input).toHaveValue('#abcdef')
    expect(delayed.save.mock.calls).toStrictEqual([['background', '#abcdef']])
  })

  it('途中の文字を打ち直してもカーソル位置が保たれる', async () => {
    const user = userEvent.setup()
    const { delayed, input } = renderBackgroundInput()

    await user.type(input, '{Backspace}9', {
      initialSelectionStart: 4,
      initialSelectionEnd: 4,
    })

    expect(input).toHaveValue('#129456')
    expect(input.selectionStart).toBe(4)
    delayed.finishAll()
    await vi.waitFor(() => {
      expect(screen.getByTestId('color-picker-background')).toHaveValue(
        '#129456',
      )
    })
    expect(input).toHaveValue('#129456')
    expect(input.selectionStart).toBe(4)
  })

  it('不完全な色コードは保存せず、欄を離れると保存済みの値に戻す', async () => {
    const user = userEvent.setup()
    const { delayed, input } = renderBackgroundInput()

    await user.clear(input)
    expect(input).toHaveValue('')
    await user.type(input, '#ff5')

    expect(input).toHaveValue('#ff5')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(delayed.save).not.toHaveBeenCalled()

    await user.tab()

    expect(input).toHaveValue('#123456')
    expect(input).toHaveAttribute('aria-invalid', 'false')
    expect(delayed.save).not.toHaveBeenCalled()
  })

  it('IME の変換中の文字はそのまま欄に残し、保存しない', () => {
    const { delayed, input } = renderBackgroundInput()

    fireEvent.compositionStart(input)
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(input, { target: { value: '＃ｆｆ' } })

    expect(input).toHaveValue('＃ｆｆ')
    expect(delayed.save).not.toHaveBeenCalled()
  })

  it('貼り付けた色コードは前後の空白を除いてすぐに保存する', async () => {
    const user = userEvent.setup()
    const { delayed, input } = renderBackgroundInput()

    await user.clear(input)
    await user.paste(' #ABCDEF ')

    expect(delayed.save.mock.calls).toStrictEqual([['background', '#ABCDEF']])
  })

  it('欄を離れた後の外からの色の変更を表示する', async () => {
    const user = userEvent.setup()
    const { input } = renderBackgroundInput()

    await user.clear(input)
    await user.click(screen.getByRole('button', { name: 'external change' }))

    expect(input).toHaveValue('#000000')
  })

  it('色の選択欄の変更は保存する', () => {
    const { delayed, picker } = renderBackgroundInput()

    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(picker, { target: { value: '#ff0000' } })

    expect(delayed.save.mock.calls).toStrictEqual([['background', '#ff0000']])
  })
})
