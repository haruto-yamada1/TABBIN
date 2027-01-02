// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Children, createElement, isValidElement } from 'react'
import { assert, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  DARK_VIVID_COLORS,
  HIGH_CONTRAST_COLORS,
} from '@/constants/colorPresets'
import type { UserSettings } from '@/contexts/settings/public-api'
import { OptionsPage } from '@/features/options/routes/OptionsRoute'
import { pressImeConfirmEnter } from '@/test/imeEvents'

const mocked = vi.hoisted(() => ({
  addExcludePattern: vi.fn(),
  confirmationConfirm: vi.fn(),
  handleApplyPreset: vi.fn(),
  handleColorChange: vi.fn(),
  handleExcludePatternInputChange: vi.fn(),
  handleResetColors: vi.fn(),
  handleResetFontSize: vi.fn(),
  handleSelectAutoDelete: vi.fn(),
  handleSelectClickBehavior: vi.fn(),
  hideConfirmation: vi.fn(),
  inputProps: [] as Record<string, unknown>[],
  removeExcludePattern: vi.fn(),
  selectContentProps: [] as Record<string, unknown>[],
  setExcludePatternInput: vi.fn(),
  setSettings: vi.fn(),
  theme: 'system' as 'dark' | 'light' | 'system' | 'user',
  settings: {
    autoDeletePeriod: 'never',
    clickBehavior: 'saveSameDomainTabs',
    colors: {},
    confirmDeleteAll: false,
    confirmDeleteEach: false,
    enableCategories: true,
    excludePatterns: ['chrome://'],
    excludePinnedTabs: false,
    fontSizePercent: 100,
    ollamaModel: 'llama3.2',
    openAllInNewWindow: false,
    openUrlInBackground: false,
    removeTabAfterExternalDrop: false,
    removeTabAfterOpen: false,
    showSavedTime: false,
  } as UserSettings,
  updateSetting: vi.fn(),
  useAutoDeletePeriodResult: {
    confirmationState: {
      isVisible: true,
      message: '確認メッセージ',
      onConfirm: vi.fn(),
    },
    handleAutoDeletePeriodChange: vi.fn(),
    hideConfirmation: vi.fn(),
    pendingAutoDeletePeriod: null,
    prepareAutoDeletePeriod: vi.fn(),
  },
  useSettingsResult: {
    addExcludePattern: vi.fn(),
    excludePatternInput: '',
    handleExcludePatternInputChange: vi.fn(),
    isLoading: false,
    removeExcludePattern: vi.fn(),
    setSettings: vi.fn(),
    settings: {} as UserSettings,
    setExcludePatternInput: vi.fn(),
    updateSetting: vi.fn(),
  },
}))

vi.mock('@/components/ModeToggle', () => ({
  ModeToggle: () => createElement('div', null, 'ModeToggle'),
}))

vi.mock('@/components/ThemeProvider', () => ({
  useTheme: () => ({
    setTheme: vi.fn(),
    theme: mocked.theme,
  }),
}))

vi.mock('@/features/i18n/components/LanguageSelect', () => ({
  LanguageSelect: () => createElement('div', null, 'LanguageSelect'),
}))

vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onClick,
    type = 'button',
    asChild = false,
    ...props
  }: {
    children: React.ReactNode
    onClick?: () => void
    type?: 'button' | 'submit'
  } & Record<string, unknown>): React.ReactNode => {
    if (asChild) {
      return children
    }
    return (
      // eslint-disable-next-line react/button-has-type -- preserve the mocked Button's variable type
      <button onClick={onClick} type={type} {...props}>
        {children}
      </button>
    )
  },
}))

vi.mock('@/components/ui/checkbox', () => ({
  Checkbox: ({
    checked,
    id,
    onCheckedChange,
  }: {
    checked?: boolean
    id?: string
    onCheckedChange?: (checked: boolean) => void
  }) => (
    <input
      id={id}
      type='checkbox'
      checked={checked}
      onChange={(event) => onCheckedChange?.(event.target.checked)}
    />
  ),
}))

vi.mock('@/components/ui/input', () => ({
  Input: (props: Record<string, unknown>) => {
    mocked.inputProps.push(props)
    return <input {...props} />
  },
}))

vi.mock('@/components/ui/label', () => ({
  Label: ({
    children,
    htmlFor,
    ...props
  }: {
    children: React.ReactNode
    htmlFor?: string
  } & Record<string, unknown>) => (
    <label htmlFor={htmlFor} {...props}>
      {children}
    </label>
  ),
}))

vi.mock('@/components/ui/select', () => ({
  Select: ({
    children,
    onValueChange,
    value,
  }: {
    children: React.ReactNode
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
        id={triggerId}
        onChange={(event) => onValueChange?.(event.target.value)}
        value={value}
      >
        {children}
      </select>
    )
  },
  SelectContent: ({
    children,
    ...props
  }: {
    children: React.ReactNode
  } & Record<string, unknown>) => {
    mocked.selectContentProps.push(props)
    return <>{children}</>
  },
  SelectItem: ({
    children,
    value,
  }: {
    children: React.ReactNode
    value: string
  }) => <option value={value}>{children}</option>,
  SelectTrigger: () => null,
  SelectValue: () => null,
}))

vi.mock('@/components/ui/sonner', () => ({
  Toaster: () => createElement('div', null, 'Toaster'),
}))

vi.mock('@/features/options/ImportExportSettings', () => ({
  ImportExportSettings: () =>
    createElement('div', null, 'ImportExportSettings'),
}))

vi.mock('@/features/options/hooks/useSettings', () => ({
  useSettings: () => mocked.useSettingsResult,
}))

vi.mock('@/features/options/hooks/useColorSettings', () => ({
  useColorSettings: () => ({
    handleApplyPreset: mocked.handleApplyPreset,
    handleColorChange: mocked.handleColorChange,
    handleResetColors: mocked.handleResetColors,
  }),
}))

vi.mock('@/features/options/hooks/useAutoDeletePeriod', () => ({
  useAutoDeletePeriod: () => mocked.useAutoDeletePeriodResult,
}))

vi.mock('@/features/i18n/context/I18nProvider', () => ({
  useI18n: () => ({
    t: (key: string, fallback?: string, values?: Record<string, string>) => {
      const messages: Record<string, string> = {
        'common.reset': 'Reset',
        'common.loading': 'Loading...',
        'options.autoDelete.allWindows': 'Open all tabs in a new window',
        'options.autoDelete.allWindowsDescription':
          'When enabled, the "Open all" button opens tabs in a new window.',
        'options.autoDelete.background': 'Open in background tabs',
        'options.autoDelete.confirmDeleteAll': 'Confirm before deleting all',
        'options.autoDelete.confirmDeleteAllDescription':
          'When enabled, a confirmation dialog appears before deleting all tabs in a category.',
        'options.autoDelete.confirmDeleteEach': 'Confirm before deleting tabs',
        'options.autoDelete.confirmDeleteEachDescription':
          'When enabled, a confirmation dialog appears before deleting a tab.',
        'options.autoDelete.description':
          'Saved tabs are deleted automatically after the selected period.',
        'options.autoDelete.externalDrop':
          'Delete automatically after dropping into another browser',
        'options.autoDelete.externalDropDescription':
          'When enabled, saved tabs are removed after you drag and drop them into another browser.',
        'options.autoDelete.excludePinned': 'Exclude pinned tabs',
        'options.autoDelete.excludePinnedDescription':
          'When enabled, pinned tabs are excluded from saved tabs.',
        'options.autoDelete.openAfter':
          'Delete automatically after opening a saved tab',
        'options.autoDelete.openAfterDescription':
          'When enabled, a saved tab is removed from the list after you open it. When disabled, the tab stays in the list.',
        'options.autoDelete.periodLabel': 'Auto-delete period for tabs',
        'options.autoDelete.savedTime': 'Show saved time',
        'options.autoDelete.savedTimeDescription':
          'When enabled, the saved date is shown in the saved tabs list.',
        'options.autoDelete.saveInBackground': 'Open in background tabs',
        'options.autoDelete.saveInBackgroundDescription':
          'When enabled, saved tabs open in the background.',
        'options.autoDelete.selectPlaceholder': 'Select an auto-delete period',
        'options.autoDelete.shorterWarning':
          'Warning: This shortens the current period, so some tabs may be deleted immediately!',
        'options.autoDelete.validateWarning':
          'Note: Tabs older than the selected period may be deleted immediately.',
        'options.autoDelete.periodDescription':
          'Saved tabs are deleted automatically when they exceed the selected period. Applying the setting deletes tabs that have already expired.',
        'options.autoDelete.zero': 'Do not auto delete',
        'options.backupRestore': 'Backup & Restore',
        'options.behavior.description':
          'When enabled, tabs are opened in a new window.',
        'options.behaviorSettings': 'Tab behavior',
        'options.clickBehavior.allWindows':
          'Save all tabs including other windows',
        'options.clickBehavior.currentTab': 'Save current tab',
        'options.clickBehavior.sameDomain':
          'Save all tabs from the current domain',
        'options.clickBehavior.windowTabs': 'Save all tabs in the window',
        'options.ollama.baseUrlLabel': 'Ollama connection URL',
        'options.clickBehaviorLabel': 'Click action',
        'options.clickBehaviorPlaceholder': 'Select click action',
        'options.color.advancedSettings': 'Advanced settings',
        'options.color.background': 'Background',
        'options.color.border': 'Border',
        'options.color.card': 'Card background',
        'options.color.cardForeground': 'Card text',
        'options.color.chart1': 'Chart 1',
        'options.color.chart2': 'Chart 2',
        'options.color.chart3': 'Chart 3',
        'options.color.chart4': 'Chart 4',
        'options.color.chart5': 'Chart 5',
        'options.color.destructive': 'Destructive background',
        'options.color.destructiveForeground': 'Destructive text',
        'options.color.foreground': 'Text',
        'options.color.hexLabel': 'hex color code',
        'options.color.hexPlaceholder': 'e.g. #FF5733, #3366CC',
        'options.color.input': 'Input background',
        'options.color.muted': 'Muted background',
        'options.color.mutedForeground': 'Sub text',
        'options.color.pickerLabel': 'color picker',
        'options.color.popover': 'Popover',
        'options.color.popoverForeground': 'Popover text',
        'options.color.presetApplied': 'Applied color preset',
        'options.color.presetDarkVivid': 'Dark vivid',
        'options.color.presetError': 'Failed to apply color preset',
        'options.color.presetHighContrast': 'High contrast',
        'options.color.presetStandard': 'Standard',
        'options.color.presetTitle': 'Color presets',
        'options.color.primary': 'Primary background',
        'options.color.primaryForeground': 'Primary text',
        'options.color.ring': 'Ring',
        'options.color.secondary': 'Secondary background',
        'options.color.secondaryForeground': 'Secondary text',
        'options.color.sidebar': 'Sidebar background',
        'options.color.sidebarAccent': 'Sidebar accent background',
        'options.color.sidebarAccentForeground': 'Sidebar accent text',
        'options.color.sidebarBorder': 'Sidebar border',
        'options.color.sidebarForeground': 'Sidebar text',
        'options.color.sidebarPrimary': 'Sidebar primary background',
        'options.color.sidebarPrimaryForeground': 'Sidebar primary text',
        'options.color.sidebarRing': 'Sidebar ring',
        'options.contact': 'Contact',
        'options.contactDescription':
          'Google Forms is used. A Google account is required because image uploads are enabled.',
        'options.fontSize.currentValue': 'Current value',
        'options.fontSize.description':
          'Adjust the font size used across the extension.',
        'options.fontSize.inputLabel': 'Font size percentage',
        'options.fontSize.rangeLabel': 'Font size slider',
        'options.excludePatterns.add': 'Add',
        'options.excludePatterns.empty': 'No exclude patterns',
        'options.excludePatterns.help':
          'Matching URLs are not saved and tabs are not closed.',
        'options.excludePatterns.label':
          'URLs that should not be saved or closed',
        'options.excludePatterns.placeholder': 'e.g. chrome-extension://',
        'options.excludePatterns.title': 'Exclude settings',
        'options.excludePatterns.removeAria':
          'Remove exclude pattern {{pattern}}',
        'options.previewColorCustomization': 'Color customization',
        'options.previewFontSizeCustomization': 'Font size',
        'options.previewColorCustomizationReset': 'Reset',
        'options.releaseNotes': 'Release Notes',
        'options.showSavedTimeDescription':
          'When enabled, the saved date is shown in the saved tabs list.',
        'options.title': 'Options',
      }

      const template = messages[key] ?? fallback ?? key

      return template.replaceAll(
        /\{\{(\w+)\}\}/g,
        (_match: string, token: string) => values?.[token] ?? '',
      )
    },
  }),
}))

const importBootstrapModule = async () => {
  vi.resetModules()
  return import('./main')
}

const resetHookState = () => {
  mocked.updateSetting.mockResolvedValue(true)
  mocked.theme = 'system'
  mocked.handleApplyPreset.mockReset()
  mocked.handleColorChange.mockReset()
  mocked.handleResetColors.mockReset()
  mocked.handleResetFontSize.mockReset()
  mocked.hideConfirmation.mockReset()
  mocked.inputProps = []
  mocked.selectContentProps = []
  mocked.addExcludePattern.mockResolvedValue(true)
  mocked.removeExcludePattern.mockResolvedValue(undefined)
  mocked.useSettingsResult = {
    addExcludePattern: mocked.addExcludePattern,
    excludePatternInput: '',
    handleExcludePatternInputChange: mocked.handleExcludePatternInputChange,
    isLoading: false,
    removeExcludePattern: mocked.removeExcludePattern,
    setSettings: mocked.setSettings,
    settings: mocked.settings,
    setExcludePatternInput: mocked.setExcludePatternInput,
    updateSetting: mocked.updateSetting,
  }
  mocked.useAutoDeletePeriodResult = {
    confirmationState: {
      isVisible: true,
      message: '確認メッセージ',
      onConfirm: mocked.confirmationConfirm,
    },
    handleAutoDeletePeriodChange: mocked.handleSelectAutoDelete,
    hideConfirmation: mocked.hideConfirmation,
    pendingAutoDeletePeriod: null,
    prepareAutoDeletePeriod: vi.fn(),
  }
}

describe('options route behavior', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetHookState()
    const chromeGlobal = globalThis as unknown as { chrome: typeof chrome }
    chromeGlobal.chrome = {
      runtime: {
        getURL: vi.fn((path: string) => `chrome-extension://id/${path}`),
      },
    } as unknown as typeof chrome
    vi.spyOn(window, 'open').mockImplementation(vi.fn() as never)
  })

  afterEach(() => {
    cleanup()
  })

  it('loading 中はローディング表示を返す', () => {
    mocked.useSettingsResult.isLoading = true

    render(createElement(OptionsPage))

    expect(screen.getByRole('status')).toBeTruthy()
    expect(screen.queryByText('Loading...')).toBeNull()
  })

  it('clickBehavior の select を変更すると updateSetting が呼ばれる', async () => {
    const user = userEvent.setup()
    render(createElement(OptionsPage))

    expect(screen.queryByText('Current value')).toBeNull()

    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Click action' }),
      'saveWindowTabs',
    )
    expect(mocked.updateSetting).toHaveBeenCalledWith(
      'clickBehavior',
      'saveWindowTabs',
    )
  })

  it('Ollama 接続先の select を変更すると updateSetting が呼ばれる', async () => {
    const user = userEvent.setup()
    render(createElement(OptionsPage))

    const selector = screen.getByRole('combobox', {
      name: 'Ollama connection URL',
    })
    expect(selector).toHaveValue('http://localhost:11434')
    await user.selectOptions(selector, 'http://127.0.0.1:11434')

    expect(mocked.updateSetting).toHaveBeenCalledWith(
      'ollamaBaseUrl',
      'http://127.0.0.1:11434',
    )
  })

  it('auto delete 系の checkbox を変更すると updateSetting が呼ばれる', async () => {
    const user = userEvent.setup()
    render(createElement(OptionsPage))

    await user.click(
      screen.getByLabelText('Delete automatically after opening a saved tab'),
    )
    await user.click(
      screen.getByLabelText(
        'Delete automatically after dropping into another browser',
      ),
    )
    await user.click(screen.getByLabelText('Exclude pinned tabs'))
    await user.click(screen.getByLabelText('Open in background tabs'))
    await user.click(screen.getByLabelText('Open all tabs in a new window'))
    await user.click(screen.getByLabelText('Show saved time'))
    await user.click(screen.getByLabelText('Confirm before deleting tabs'))
    await user.click(screen.getByLabelText('Confirm before deleting all'))

    expect(mocked.updateSetting).toHaveBeenCalledWith(
      'removeTabAfterOpen',
      true,
    )
    expect(mocked.updateSetting).toHaveBeenCalledWith(
      'removeTabAfterExternalDrop',
      true,
    )
    expect(mocked.updateSetting).toHaveBeenCalledWith('excludePinnedTabs', true)
    expect(mocked.updateSetting).toHaveBeenCalledWith(
      'openUrlInBackground',
      true,
    )
    expect(mocked.updateSetting).toHaveBeenCalledWith(
      'openAllInNewWindow',
      true,
    )
    expect(mocked.updateSetting).toHaveBeenCalledWith('showSavedTime', true)
    expect(mocked.updateSetting).toHaveBeenCalledWith('confirmDeleteEach', true)
    expect(mocked.updateSetting).toHaveBeenCalledWith('confirmDeleteAll', true)
  })

  it('exclude pattern を blur / Add ボタン / Enter / Remove ボタンで追加・削除できる', async () => {
    const user = userEvent.setup()
    render(createElement(OptionsPage))

    const excludeInput = screen.getByPlaceholderText('e.g. chrome-extension://')
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(excludeInput, { target: { value: 'https://example.com' } })
    expect(mocked.handleExcludePatternInputChange).toHaveBeenCalledTimes(1)
    fireEvent.blur(excludeInput)
    expect(mocked.addExcludePattern).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(mocked.addExcludePattern).toHaveBeenCalledTimes(2)

    await user.type(excludeInput, '{Enter}')
    expect(mocked.addExcludePattern).toHaveBeenCalledTimes(3)

    await user.click(
      screen.getByRole('button', {
        name: 'Remove exclude pattern chrome://',
      }),
    )
    expect(mocked.removeExcludePattern).toHaveBeenCalledWith('chrome://')
  })

  it('font size slider / input / Reset ボタンでフォントサイズを変更できる', async () => {
    const user = userEvent.setup()
    render(createElement(OptionsPage))

    const resetButtons = screen.getAllByRole('button', { name: 'Reset' })

    const resetButton = resetButtons[0]
    assert.isDefined(resetButton)
    await user.click(resetButton)
    expect(mocked.updateSetting).toHaveBeenCalledWith('fontSizePercent', 100)

    const fontSizeSlider = screen.getByLabelText('Font size slider')
    const updateSettingCallCount = mocked.updateSetting.mock.calls.length

    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(fontSizeSlider, { target: { value: '125' } })
    expect(mocked.updateSetting).toHaveBeenCalledTimes(updateSettingCallCount)
    expect(
      (screen.getByLabelText('Font size percentage') as HTMLInputElement).value,
    ).toBe('125')

    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.mouseUp(fontSizeSlider)
    expect(mocked.updateSetting).toHaveBeenCalledWith('fontSizePercent', 125)

    await user.clear(screen.getByLabelText('Font size percentage'))
    await user.type(screen.getByLabelText('Font size percentage'), '501')
    fireEvent.blur(screen.getByLabelText('Font size percentage'))
    expect(mocked.updateSetting).toHaveBeenCalledWith('fontSizePercent', 500)
  })

  it('color preset ボタンでプリセット全体を適用できる', async () => {
    const user = userEvent.setup()
    render(createElement(OptionsPage))

    expect(screen.getByRole('button', { name: 'Standard' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    await user.click(screen.getByRole('button', { name: 'Dark vivid' }))
    expect(mocked.handleApplyPreset).toHaveBeenCalledWith(
      expect.objectContaining({
        colors: DARK_VIVID_COLORS,
        id: 'dark-vivid',
      }),
    )

    await user.click(screen.getByRole('button', { name: 'High contrast' }))
    expect(mocked.handleApplyPreset).toHaveBeenCalledWith(
      expect.objectContaining({
        colors: HIGH_CONTRAST_COLORS,
        id: 'high-contrast',
      }),
    )
  })

  it('color input / hex input / Reset colors ボタンで色を変更できる', async () => {
    const user = userEvent.setup()
    render(createElement(OptionsPage))

    const resetButtons = screen.getAllByRole('button', { name: 'Reset' })

    const resetButton = resetButtons[1]
    assert.isDefined(resetButton)
    await user.click(resetButton)
    expect(mocked.handleResetColors).toHaveBeenCalledTimes(1)

    const advancedSettings = screen.getByRole('group', {
      name: 'Advanced settings',
    })
    expect(advancedSettings).not.toHaveAttribute('open')
    await user.click(screen.getByText('Advanced settings'))
    expect(advancedSettings).toHaveAttribute('open')

    const colorInput = screen.getByTestId('color-picker-background')
    const hexInput = screen.getAllByPlaceholderText('e.g. #FF5733, #3366CC')[0]
    assert.isDefined(hexInput)
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(colorInput, { target: { value: '#ffffff' } })
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(colorInput, { target: { value: '#ffffff' } })
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(hexInput, { target: { value: '#000000' } })

    expect(mocked.handleColorChange).toHaveBeenCalled()
  })

  it('Contact / Release Notes の外部リンクを noopener,noreferrer 付きで window.open する', async () => {
    const user = userEvent.setup()
    render(createElement(OptionsPage))

    await user.click(screen.getByRole('button', { name: 'Contact' }))
    await user.click(screen.getByRole('button', { name: 'Release Notes' }))

    expect(window.open).toHaveBeenCalledWith(
      'https://forms.gle/c9gBiF2TmgXaeU7J6',
      '_blank',
      'noopener,noreferrer',
    )
    expect(window.open).toHaveBeenCalledWith(
      'chrome-extension://id/changelog.html',
      '_blank',
      'noopener,noreferrer',
    )
  })

  it('変換を確定する Enter では除外パターンを追加せず、確定後の Enter で追加する', async () => {
    const user = userEvent.setup()
    render(createElement(OptionsPage))
    const excludeInput = screen.getByPlaceholderText('e.g. chrome-extension://')

    pressImeConfirmEnter(excludeInput)
    expect(mocked.addExcludePattern).not.toHaveBeenCalled()

    await user.type(excludeInput, '{Enter}')
    expect(mocked.addExcludePattern).toHaveBeenCalledOnce()
  })

  it('Enter 以外のキー入力では除外パターンを追加しない', async () => {
    const user = userEvent.setup()
    render(createElement(OptionsPage))

    const excludePatternInput = screen.getAllByPlaceholderText(
      'e.g. chrome-extension://',
    )[0]
    assert.isDefined(excludePatternInput)
    await user.type(excludePatternInput, '{Escape}')

    expect(mocked.addExcludePattern).not.toHaveBeenCalled()
  })
})

describe('options bootstrap redirect', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('redirect helper は options entrypoint を app route へ変換する', async () => {
    const { redirectToApp } = await importBootstrapModule()
    const replace = vi.fn()

    expect(redirectToApp('/options.html', '', replace)).toBe(
      'app.html#/options',
    )
    expect(replace).toHaveBeenCalledWith('app.html#/options')
  })

  it('DOMContentLoaded の redirect handler を登録する', async () => {
    let domReadyHandler: EventListener | undefined

    vi.spyOn(document, 'addEventListener').mockImplementation(((
      type: string,
      callback: EventListenerOrEventListenerObject | null,
    ) => {
      if (type === 'DOMContentLoaded' && typeof callback === 'function') {
        domReadyHandler = callback
      }
    }) as typeof document.addEventListener)

    await importBootstrapModule()

    expect(domReadyHandler).toBeTypeOf('function')
  })
})
