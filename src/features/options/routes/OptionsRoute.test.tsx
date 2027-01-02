// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Children, isValidElement } from 'react'
import type { ReactNode } from 'react'
import { assert, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { colorOptions } from '@/constants/colorOptions'
import {
  colorPresets,
  DARK_VIVID_COLORS,
  HIGH_CONTRAST_COLORS,
} from '@/constants/colorPresets'
import type { UserSettings } from '@/contexts/settings/public-api'
import { pressImeConfirmEnter } from '@/test/imeEvents'

import { OptionsRoute } from './OptionsRoute'
import {
  createResetFontSizeInputValueUpdater,
  resetFontSizeInputState,
  resetFontSizeInputValue,
} from './optionsRoute.helpers'

const optionsRouteMocks = vi.hoisted(() => ({
  handleApplyPreset: vi.fn(),
  handleColorChange: vi.fn(),
  handleResetColors: vi.fn(),
  loadError: null as 'invalid' | 'unavailable' | null,
  retryLoadSettings: vi.fn(),
  resetInvalidSettings: vi.fn(),
  settings: undefined as UserSettings | undefined,
  theme: 'system' as 'dark' | 'light' | 'system' | 'user',
  updateSetting: vi.fn(),
}))

vi.mock('@/features/i18n/context/I18nProvider', () => ({
  useI18n: () => ({
    t: (key: string) => key,
  }),
}))

vi.mock('@/components/ModeToggle', () => ({
  ModeToggle: () => <div>mode-toggle</div>,
}))

vi.mock('@/components/ThemeProvider', () => ({
  useTheme: () => ({
    setTheme: vi.fn(),
    theme: optionsRouteMocks.theme,
  }),
}))

vi.mock('@/components/ui/sonner', () => ({
  Toaster: () => <div>toaster</div>,
}))

vi.mock('@/features/i18n/components/LanguageSelect', () => ({
  LanguageSelect: () => <div>language-select</div>,
}))

vi.mock('@/features/options/ImportExportSettings', () => ({
  ImportExportSettings: () => <div>import-export-settings</div>,
}))

vi.mock('@/features/options/SavedTabTitleSettings', () => ({
  SavedTabTitleSettings: () => <h2>options.savedTabTitle.title</h2>,
}))

vi.mock(
  '@/features/periodic-execution/components/ReviewReminderSettings',
  () => ({
    ReviewReminderSettings: () => <h2>options.review.title</h2>,
  }),
)

vi.mock('@/components/ui/select', () => ({
  Select: ({
    children,
    onValueChange,
    value,
  }: {
    children?: ReactNode
    onValueChange?: (value: string) => void
    value?: string
  }) => {
    const trigger = Children.toArray(children).find(
      (child) => isValidElement<{ id?: string }>(child) && child.props.id,
    )
    const triggerId = isValidElement<{ id?: string }>(trigger)
      ? trigger.props.id
      : undefined

    return (
      <select
        aria-label={triggerId}
        onChange={(event) => onValueChange?.(event.target.value)}
        value={value}
      >
        {children}
      </select>
    )
  },

  SelectContent: ({ children }: { children?: ReactNode }) => <>{children}</>,
  SelectItem: ({
    children,
    value,
  }: {
    children?: ReactNode
    value: string
  }) => <option value={value}>{children}</option>,

  SelectTrigger: ({ children }: { children?: ReactNode }) => <>{children}</>,
  SelectValue: ({ placeholder }: { placeholder?: string }) => (
    <>{placeholder}</>
  ),
}))

vi.mock('@/components/ui/checkbox', () => ({
  Checkbox: ({
    checked,
    disabled,
    id,
    onCheckedChange,
  }: {
    checked?: boolean
    disabled?: boolean
    id?: string
    onCheckedChange?: (checked: boolean) => void
  }) => (
    <input
      checked={Boolean(checked)}
      disabled={disabled}
      id={id}
      onChange={(event) => onCheckedChange?.(event.target.checked)}
      type='checkbox'
    />
  ),
}))

vi.mock('@/features/options/hooks/useColorSettings', () => ({
  useColorSettings: () => ({
    handleApplyPreset: optionsRouteMocks.handleApplyPreset,
    handleColorChange: optionsRouteMocks.handleColorChange,
    handleResetColors: optionsRouteMocks.handleResetColors,
  }),
}))

vi.mock('@/features/options/hooks/useSettings', () => ({
  useSettings: () => ({
    addExcludePattern: vi.fn(async () => false),
    excludePatternInput: '',
    handleExcludePatternInputChange: vi.fn(),
    isLoading: false,
    loadError: optionsRouteMocks.loadError,
    retryLoadSettings: optionsRouteMocks.retryLoadSettings,
    resetInvalidSettings: optionsRouteMocks.resetInvalidSettings,
    removeExcludePattern: vi.fn(),
    setSettings: vi.fn(),
    settings: optionsRouteMocks.settings,
    updateSetting: optionsRouteMocks.updateSetting,
  }),
}))

const createSettings = (
  override: Partial<UserSettings> = {},
): UserSettings => ({
  autoDeletePeriod: 'never',
  clickBehavior: 'saveSameDomainTabs',
  colors: {},
  confirmDeleteAll: false,
  confirmDeleteEach: false,
  enableCategories: true,
  excludePatterns: ['chrome://', '  ', 'https://example.com'],
  excludePinnedTabs: true,
  focusExistingOpenTab: false,
  fontSizePercent: 100,
  openAllInNewWindow: false,
  openUrlInBackground: true,
  protectFavoriteFromAutoRemoval: true,
  removeTabAfterExternalDrop: true,
  removeTabAfterOpen: true,
  showRelativeSavedTime: false,
  showSavedTime: false,
  ...override,
})

describe('OptionsRoute', () => {
  it('読込失敗では編集を止め再試行導線だけを表示する', async () => {
    optionsRouteMocks.settings = createSettings()
    optionsRouteMocks.loadError = 'unavailable'
    render(<OptionsRoute />)
    expect(screen.getByRole('alert')).toHaveTextContent(
      'options.settingsRead.unavailable',
    )
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(
      screen.getByRole('button', { name: 'options.settingsRead.retry' }),
    )
    expect(optionsRouteMocks.retryLoadSettings).toHaveBeenCalledTimes(1)
    expect(
      screen.queryByRole('button', { name: 'options.settingsRead.reset' }),
    ).not.toBeInTheDocument()
  })

  it('不正設定に限り明示リセットを表示する', async () => {
    optionsRouteMocks.settings = createSettings()
    optionsRouteMocks.loadError = 'invalid'
    render(<OptionsRoute />)
    const user = userEvent.setup()
    await user.click(
      screen.getByRole('button', { name: 'options.settingsRead.reset' }),
    )
    expect(optionsRouteMocks.resetInvalidSettings).toHaveBeenCalledTimes(1)
  })

  it.each([{}, { autoRemoveOpenTabs: true }])(
    '開いているタブの自動削除は表示設定から独立して切り替わる %j',
    async (setting) => {
      optionsRouteMocks.settings = createSettings({
        ...setting,
        showOpenTabs: false,
      })
      const user = userEvent.setup()
      render(<OptionsRoute />)
      const checkbox = screen.getByRole('checkbox', {
        name: 'options.autoDelete.openTabs',
      })
      const enabled = 'autoRemoveOpenTabs' in setting
      expect(checkbox).toHaveProperty('checked', enabled)
      await user.click(checkbox)
      expect(optionsRouteMocks.updateSetting).toHaveBeenCalledExactlyOnceWith(
        'autoRemoveOpenTabs',
        !enabled,
      )
    },
  )

  it('今開いているタブの表示は未設定ならONで表示する', () => {
    optionsRouteMocks.settings = createSettings()
    render(<OptionsRoute />)
    expect(
      screen.getByRole('checkbox', { name: 'options.showOpenTabs' }),
    ).toBeChecked()
  })

  it.each([false, true])(
    '今開いているタブの表示設定%sを切り替える',
    async (showOpenTabs) => {
      optionsRouteMocks.settings = createSettings({ showOpenTabs })
      const user = userEvent.setup()
      render(<OptionsRoute />)
      const checkbox = screen.getByRole('checkbox', {
        name: 'options.showOpenTabs',
      })
      expect(checkbox).toHaveProperty('checked', showOpenTabs)
      await user.click(checkbox)
      expect(optionsRouteMocks.updateSetting).toHaveBeenCalledExactlyOnceWith(
        'showOpenTabs',
        !showOpenTabs,
      )
    },
  )

  it.each([false, true])(
    'お気に入り自動削除保護の設定%sを切り替える',
    async (protectFavoriteFromAutoRemoval) => {
      optionsRouteMocks.settings = createSettings({
        protectFavoriteFromAutoRemoval,
      })
      const user = userEvent.setup()
      render(<OptionsRoute />)
      const checkbox = screen.getByRole('checkbox', {
        name: 'options.autoDelete.protectFavorites',
      })
      expect(checkbox).toHaveProperty('checked', protectFavoriteFromAutoRemoval)
      await user.click(checkbox)
      expect(optionsRouteMocks.updateSetting).toHaveBeenCalledExactlyOnceWith(
        'protectFavoriteFromAutoRemoval',
        !protectFavoriteFromAutoRemoval,
      )
    },
  )

  it.each([false, true])('親OFFなら子の値%sを保って無効化する', (child) => {
    optionsRouteMocks.settings = createSettings({
      showSavedTime: false,
      showRelativeSavedTime: child,
    })
    render(<OptionsRoute />)
    const checkbox = screen.getByRole('checkbox', {
      name: 'options.showRelativeSavedTime',
    })
    expect(checkbox).toBeDisabled()
    expect(checkbox).toHaveProperty('checked', child)
  })

  it('親ONなら子設定のみを更新し、親OFFでも子をリセットしない', async () => {
    optionsRouteMocks.settings = createSettings({ showSavedTime: true })
    const user = userEvent.setup()
    render(<OptionsRoute />)
    const checkbox = screen.getByRole('checkbox', {
      name: 'options.showRelativeSavedTime',
    })
    expect(checkbox).toBeEnabled()
    await user.click(checkbox)
    expect(optionsRouteMocks.updateSetting).toHaveBeenCalledWith(
      'showRelativeSavedTime',
      true,
    )
    optionsRouteMocks.updateSetting.mockClear()
    await user.click(
      screen.getByRole('checkbox', {
        name: 'options.autoDelete.savedTime',
      }),
    )
    expect(optionsRouteMocks.updateSetting).toHaveBeenCalledExactlyOnceWith(
      'showSavedTime',
      false,
    )
  })

  it('font size helper は input value だけを既定値へ戻す', () => {
    expect(
      resetFontSizeInputValue(
        {
          fontSizeInputValue: '',
          other: 'keep',
        },
        120,
      ),
    ).toStrictEqual({
      fontSizeInputValue: '120',
      other: 'keep',
    })
    expect(
      createResetFontSizeInputValueUpdater(110)({
        fontSizeInputValue: '90',
      }),
    ).toStrictEqual({
      fontSizeInputValue: '110',
    })
    const setValues = vi.fn()
    resetFontSizeInputState(setValues, 100)
    const updater = setValues.mock.calls[0]?.[0] as (values: {
      fontSizeInputValue: string
    }) => {
      fontSizeInputValue: string
    }
    expect(updater({ fontSizeInputValue: '90' })).toStrictEqual({
      fontSizeInputValue: '100',
    })
  })

  beforeEach(() => {
    optionsRouteMocks.loadError = null
    vi.clearAllMocks()
    optionsRouteMocks.settings = createSettings()
    optionsRouteMocks.theme = 'system'
    optionsRouteMocks.updateSetting.mockResolvedValue(true)
    vi.stubGlobal('chrome', {
      runtime: {
        getURL: vi.fn((path: string) => `chrome-extension://tabbin/${path}`),
      },
    })
    vi.spyOn(window, 'open').mockImplementation(() => null)
  })

  afterEach(() => {
    cleanup()
  })

  it('Ollama 接続設定の既定の接続先を表示する', () => {
    render(<OptionsRoute />)

    expect(
      screen.getByRole('heading', { name: 'options.ollama.title' }),
    ).toBeTruthy()
    expect(
      screen.getByRole('combobox', { name: 'ollama-base-url' }),
    ).toHaveValue('http://localhost:11434')
  })

  it('選択した Ollama 接続先を既存の設定保存へ渡す', async () => {
    const user = userEvent.setup()
    render(<OptionsRoute />)

    await user.selectOptions(
      screen.getByRole('combobox', { name: 'ollama-base-url' }),
      'http://127.0.0.1:11434',
    )

    expect(optionsRouteMocks.updateSetting).toHaveBeenCalledWith(
      'ollamaBaseUrl',
      'http://127.0.0.1:11434',
    )
  })

  it('renders settings sections and commits font size controls', async () => {
    const user = userEvent.setup()
    render(<OptionsRoute />)

    expect(screen.getByText('options.title')).toBeTruthy()
    expect(screen.getByText('import-export-settings')).toBeTruthy()
    expect(
      screen.queryByRole('heading', { name: 'options.review.title' }),
    ).not.toBeInTheDocument()

    const slider = screen.getByLabelText('options.fontSize.rangeLabel')
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(slider, { target: { value: '125' } })
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.keyUp(slider, { key: 'Tab' })
    expect(optionsRouteMocks.updateSetting).not.toHaveBeenCalledWith(
      'fontSizePercent',
      125,
    )

    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.keyUp(slider, { key: 'ArrowRight' })
    await waitFor(() => {
      expect(optionsRouteMocks.updateSetting).toHaveBeenCalledWith(
        'fontSizePercent',
        125,
      )
    })
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(slider, { target: { value: '130' } })
    fireEvent.touchEnd(slider)
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(slider, { target: { value: '135' } })
    fireEvent.blur(slider)
    await waitFor(() => {
      expect(optionsRouteMocks.updateSetting).toHaveBeenCalledWith(
        'fontSizePercent',
        135,
      )
    })

    const input = screen.getByLabelText('options.fontSize.inputLabel')
    await user.clear(input)
    fireEvent.blur(input)
    expect((input as HTMLInputElement).value).toBe('100')

    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(input, { target: { value: 'not-number' } })
    await user.type(input, '{Enter}')
    expect((input as HTMLInputElement).value).toBe('100')

    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(input, { target: { value: 'NaN' } })
    fireEvent.blur(input)
    expect((input as HTMLInputElement).value).toBe('100')

    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(input, { target: { value: 'not-number' } })
    await user.type(input, '{Escape}')
    expect((input as HTMLInputElement).value).toBe('')

    await user.type(input, '{Enter}')
    expect((input as HTMLInputElement).value).toBe('100')
  })

  it('変換を確定する Enter ではフォントサイズを保存せず、確定後の Enter で保存する', async () => {
    const user = userEvent.setup()
    render(<OptionsRoute />)
    const input = screen.getByLabelText('options.fontSize.inputLabel')
    await user.clear(input)
    await user.type(input, '120')

    pressImeConfirmEnter(input)
    expect(optionsRouteMocks.updateSetting).not.toHaveBeenCalled()

    await user.type(input, '{Enter}')
    expect(optionsRouteMocks.updateSetting).toHaveBeenCalledWith(
      'fontSizePercent',
      120,
    )
  })

  it('updates behavior, color, reset, exclude removal, and external links', async () => {
    const user = userEvent.setup()
    render(<OptionsRoute />)

    await user.selectOptions(
      screen.getByLabelText('click-behavior'),
      'saveCurrentTab',
    )
    expect(optionsRouteMocks.updateSetting).toHaveBeenCalledWith(
      'clickBehavior',
      'saveCurrentTab',
    )

    await user.click(screen.getByLabelText('options.autoDelete.openAfter'))
    expect(optionsRouteMocks.updateSetting).toHaveBeenCalledWith(
      'removeTabAfterOpen',
      false,
    )

    const advancedSettings = screen.getByRole('group', {
      name: 'options.color.advancedSettings',
    })
    expect(advancedSettings).not.toHaveAttribute('open')
    await user.click(screen.getByText('options.color.advancedSettings'))
    expect(advancedSettings).toHaveAttribute('open')

    const colorInput = screen.getAllByDisplayValue(/^#/)[0]
    assert.isDefined(colorInput)
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(colorInput, {
      target: { value: '#123456' },
    })
    expect(optionsRouteMocks.handleColorChange).toHaveBeenCalled()

    const resetButton0 = screen.getAllByText('common.reset')[0]
    assert.isDefined(resetButton0)
    await user.click(resetButton0)
    expect(optionsRouteMocks.updateSetting).toHaveBeenCalledWith(
      'fontSizePercent',
      100,
    )

    const resetButton1 = screen.getAllByText('common.reset')[1]
    assert.isDefined(resetButton1)
    await user.click(resetButton1)
    expect(optionsRouteMocks.handleResetColors).toHaveBeenCalled()

    await user.click(screen.getByText('options.contact'))
    await user.click(screen.getByText('options.releaseNotes'))

    expect(window.open).toHaveBeenCalledWith(
      'https://forms.gle/c9gBiF2TmgXaeU7J6',
      '_blank',
      'noopener,noreferrer',
    )
    expect(window.open).toHaveBeenCalledWith(
      'chrome-extension://tabbin/changelog.html',
      '_blank',
      'noopener,noreferrer',
    )
  })

  it('applies a color preset and derives the selected preset from colors and theme', async () => {
    const user = userEvent.setup()
    optionsRouteMocks.theme = 'user'
    optionsRouteMocks.settings = createSettings({
      colors: { ...DARK_VIVID_COLORS },
    })
    render(<OptionsRoute />)

    expect(
      screen.getByRole('button', { name: 'options.color.presetDarkVivid' }),
    ).toHaveAttribute('aria-pressed', 'true')
    expect(
      screen.getByRole('button', { name: 'options.color.presetStandard' }),
    ).toHaveAttribute('aria-pressed', 'false')
    expect(
      screen.getByRole('button', {
        name: 'options.color.presetHighContrast',
      }),
    ).toHaveAttribute('aria-pressed', 'false')

    await user.click(
      screen.getByRole('button', {
        name: 'options.color.presetHighContrast',
      }),
    )

    expect(optionsRouteMocks.handleApplyPreset).toHaveBeenCalledTimes(1)
    expect(optionsRouteMocks.handleApplyPreset).toHaveBeenCalledWith(
      expect.objectContaining({
        colors: HIGH_CONTRAST_COLORS,
        id: 'high-contrast',
      }),
    )
  })

  it('keeps a preset selected when only the hex letter case differs', () => {
    optionsRouteMocks.theme = 'user'
    optionsRouteMocks.settings = createSettings({
      colors: { ...DARK_VIVID_COLORS, primary: '#7dd3fc' },
    })
    render(<OptionsRoute />)

    expect(
      screen.getByRole('button', { name: 'options.color.presetDarkVivid' }),
    ).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows the standard preset preview for the system dark scheme', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(prefers-color-scheme: dark)',
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    )
    optionsRouteMocks.theme = 'system'
    optionsRouteMocks.settings = createSettings({ colors: {} })
    render(<OptionsRoute />)

    const standardButton = screen.getByRole('button', {
      name: 'options.color.presetStandard',
    })
    // eslint-disable-next-line testing-library/no-node-access -- プレビューのスウォッチ要素は装飾用で role を持たない
    const swatches = standardButton.querySelectorAll<HTMLElement>('[style]')
    expect(swatches).toHaveLength(3)
    expect(swatches[0]).toHaveStyle({ backgroundColor: '#0A0A0A' })
    expect(swatches[1]).toHaveStyle({ backgroundColor: '#FAFAFA' })
    expect(swatches[2]).toHaveStyle({ backgroundColor: '#FAFAFA' })
  })

  it('does not select a preset after manual adjustment or outside the user theme', () => {
    optionsRouteMocks.theme = 'user'
    optionsRouteMocks.settings = createSettings({
      colors: { ...DARK_VIVID_COLORS, primary: '#123456' },
    })
    const { unmount } = render(<OptionsRoute />)

    for (const preset of colorPresets) {
      expect(
        screen.getByRole('button', { name: preset.labelKey }),
      ).toHaveAttribute('aria-pressed', 'false')
    }

    unmount()
    optionsRouteMocks.theme = 'dark'
    optionsRouteMocks.settings = createSettings({
      colors: { ...HIGH_CONTRAST_COLORS },
    })
    render(<OptionsRoute />)

    for (const preset of colorPresets) {
      expect(
        screen.getByRole('button', { name: preset.labelKey }),
      ).toHaveAttribute('aria-pressed', 'false')
    }
  })

  it('gives each individual picker and hex input a unique accessible name', async () => {
    const user = userEvent.setup()
    render(<OptionsRoute />)
    await user.click(screen.getByText('options.color.advancedSettings'))

    for (const { key, labelKey } of colorOptions) {
      expect(
        screen.getByLabelText(`${labelKey} options.color.pickerLabel`),
      ).toHaveAttribute('data-testid', `color-picker-${key}`)
      expect(
        screen.getByLabelText(`${labelKey} options.color.hexLabel`),
      ).toHaveAttribute('id', `${key}-hex`)
    }
  })

  it('defines every color option as 6-digit hex for both color presets', () => {
    const optionKeys = colorOptions.map(({ key }) => key).toSorted()

    expect(colorPresets.map(({ id }) => id)).toEqual([
      'standard',
      'dark-vivid',
      'high-contrast',
    ])
    for (const colors of [DARK_VIVID_COLORS, HIGH_CONTRAST_COLORS]) {
      expect(Object.keys(colors).toSorted()).toEqual(optionKeys)
      for (const value of Object.values(colors)) {
        expect(value).toMatch(/^#[0-9A-Fa-f]{6}$/)
      }
    }
    expect(DARK_VIVID_COLORS).toMatchObject({
      background: '#0F172A',
      card: '#1E293B',
      foreground: '#F8FAFC',
      primary: '#7DD3FC',
      'primary-foreground': '#0F172A',
    })
    expect(HIGH_CONTRAST_COLORS).toMatchObject({
      background: '#FFFFFF',
      card: '#FFFFFF',
      foreground: '#000000',
      primary: '#003399',
      'primary-foreground': '#FFFFFF',
    })
  })

  it('clickBehavior 欠損時は既定値を使い、除外パターンが空なら空状態を表示する', () => {
    optionsRouteMocks.settings = createSettings({
      clickBehavior: undefined,
      excludePatterns: ['  '],
    } as unknown as Partial<UserSettings>)

    render(<OptionsRoute />)
    expect(
      (screen.getByLabelText('click-behavior') as HTMLInputElement).value,
    ).toBe('saveWindowTabs')
    expect(screen.getByText('options.excludePatterns.empty')).toBeTruthy()
  })
})
