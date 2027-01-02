// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { defaultSettings } from '@/app/composition/defaultSettings'
import { colorPresets, DARK_VIVID_COLORS } from '@/constants/colorPresets'

const mocks = vi.hoisted(() => ({
  applyColorPreset: vi.fn(),
  resetColors: vi.fn(),
  setColor: vi.fn(),
  setTheme: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}))

vi.mock('@/app/composition/optionsPreferences', () => ({
  optionsActions: {
    applyColorPreset: mocks.applyColorPreset,
    resetColors: mocks.resetColors,
    setColor: mocks.setColor,
  },
}))

vi.mock('@/components/ThemeProvider', () => ({
  useTheme: () => ({
    setTheme: mocks.setTheme,
  }),
}))

vi.mock('@/features/i18n/context/I18nProvider', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}))

vi.mock('sonner', () => ({
  toast: {
    error: mocks.toastError,
    success: mocks.toastSuccess,
  },
}))

import { useColorSettings } from './useColorSettings'

const standardPreset = colorPresets[0]
const darkVividPreset = colorPresets[1]

const createSettings = (colors: Record<string, string>) => ({
  ...defaultSettings,
  colors,
})

describe('useColorSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
    document.documentElement.removeAttribute('style')
  })

  it('applies a preset only after colors and theme persistence succeed', async () => {
    const settings = createSettings({ background: '#111111' })
    const savedSettings = createSettings({ ...DARK_VIVID_COLORS })
    mocks.applyColorPreset.mockResolvedValue(savedSettings)
    mocks.setTheme.mockResolvedValue(undefined)
    const setSettings = vi.fn()
    const { result } = renderHook(() => useColorSettings(settings, setSettings))

    let applied = false
    await act(async () => {
      applied = await result.current.handleApplyPreset(darkVividPreset)
    })

    expect(applied).toBe(true)
    expect(mocks.applyColorPreset).toHaveBeenCalledWith(DARK_VIVID_COLORS)
    expect(mocks.setTheme).toHaveBeenCalledWith('user')
    expect(setSettings).toHaveBeenCalledWith(savedSettings)
    expect(
      document.documentElement.style.getPropertyValue('--background'),
    ).toBe(DARK_VIVID_COLORS.background)
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      'options.color.presetApplied',
    )
  })

  it('rolls back saved preset colors when theme persistence fails', async () => {
    using consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined)
    const settings = createSettings({ background: '#123456' })
    const savedSettings = createSettings({ ...DARK_VIVID_COLORS })
    const restoredSettings = createSettings({ background: '#123456' })
    mocks.applyColorPreset
      .mockResolvedValueOnce(savedSettings)
      .mockResolvedValueOnce(restoredSettings)
    mocks.setTheme.mockRejectedValueOnce(new Error('theme failed'))
    const setSettings = vi.fn()
    const { result } = renderHook(() => useColorSettings(settings, setSettings))

    let applied = true
    await act(async () => {
      applied = await result.current.handleApplyPreset(darkVividPreset)
    })

    expect(applied).toBe(false)
    expect(mocks.applyColorPreset).toHaveBeenNthCalledWith(1, DARK_VIVID_COLORS)
    expect(mocks.applyColorPreset).toHaveBeenNthCalledWith(2, {
      background: '#123456',
    })
    expect(setSettings).toHaveBeenCalledTimes(1)
    expect(setSettings).toHaveBeenCalledWith(restoredSettings)
    expect(
      document.documentElement.style.getPropertyValue('--background'),
    ).toBe('')
    expect(mocks.toastError).toHaveBeenCalledWith('options.color.presetError')
    expect(consoleError).toHaveBeenCalledWith(
      'カラープリセット保存エラー:',
      expect.any(Error),
    )
  })

  it('syncs the screen to saved colors when rollback also fails', async () => {
    using consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined)
    const settings = createSettings({ background: '#123456' })
    const savedSettings = createSettings({ ...DARK_VIVID_COLORS })
    mocks.applyColorPreset
      .mockResolvedValueOnce(savedSettings)
      .mockRejectedValueOnce(new Error('rollback failed'))
    mocks.setTheme.mockRejectedValueOnce(new Error('theme failed'))
    const setSettings = vi.fn()
    const { result } = renderHook(() => useColorSettings(settings, setSettings))

    await act(async () => {
      await result.current.handleApplyPreset(darkVividPreset)
    })

    expect(setSettings).toHaveBeenCalledWith(savedSettings)
    expect(consoleError).toHaveBeenCalledWith(
      'カラー設定の復旧エラー:',
      expect.any(Error),
    )
  })

  it('applies a color change only after theme persistence succeeds', async () => {
    const settings = createSettings({})
    const savedSettings = createSettings({ primary: '#111111' })
    mocks.setColor.mockResolvedValue(savedSettings)
    mocks.setTheme.mockResolvedValue(undefined)
    const setSettings = vi.fn()
    const { result } = renderHook(() => useColorSettings(settings, setSettings))

    let applied = false
    await act(async () => {
      applied = await result.current.handleColorChange('primary', '#111111')
    })

    expect(applied).toBe(true)
    expect(mocks.setColor).toHaveBeenCalledWith('primary', '#111111')
    expect(mocks.setTheme).toHaveBeenCalledWith('user')
    expect(setSettings).toHaveBeenCalledWith(savedSettings)
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe(
      '#111111',
    )
  })

  it('rolls back a color change when theme persistence fails', async () => {
    using consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined)
    const settings = createSettings({ primary: '#222222' })
    const savedSettings = createSettings({ primary: '#111111' })
    const restoredSettings = createSettings({ primary: '#222222' })
    mocks.setColor.mockResolvedValue(savedSettings)
    mocks.setTheme.mockRejectedValueOnce(new Error('theme failed'))
    mocks.applyColorPreset.mockResolvedValueOnce(restoredSettings)
    const setSettings = vi.fn()
    const { result } = renderHook(() => useColorSettings(settings, setSettings))

    let applied = true
    await act(async () => {
      applied = await result.current.handleColorChange('primary', '#111111')
    })

    expect(applied).toBe(false)
    expect(mocks.applyColorPreset).toHaveBeenCalledWith({ primary: '#222222' })
    expect(setSettings).toHaveBeenCalledWith(restoredSettings)
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe(
      '',
    )
    expect(consoleError).toHaveBeenCalledWith(
      'カラー primary 保存エラー:',
      expect.any(Error),
    )
    expect(mocks.toastError).toHaveBeenCalledWith('options.color.saveError')
  })

  it('resets colors and syncs the already persisted system theme', async () => {
    const settings = createSettings({ ...DARK_VIVID_COLORS })
    const resetSettings = createSettings({})
    mocks.resetColors.mockResolvedValue(resetSettings)
    mocks.setTheme.mockResolvedValue(undefined)
    document.documentElement.style.setProperty('--background', '#0F172A')
    const setSettings = vi.fn()
    const { result } = renderHook(() => useColorSettings(settings, setSettings))

    let applied = false
    await act(async () => {
      applied = await result.current.handleApplyPreset(standardPreset)
    })

    expect(applied).toBe(true)
    expect(mocks.applyColorPreset).not.toHaveBeenCalled()
    expect(mocks.resetColors).toHaveBeenCalledTimes(1)
    expect(setSettings).toHaveBeenCalledWith(resetSettings)
    expect(
      document.documentElement.style.getPropertyValue('--background'),
    ).toBe('')
    expect(mocks.setTheme).toHaveBeenCalledWith('system', { persist: false })
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      'options.color.resetSuccess',
    )
  })

  it('leaves the current UI untouched when resetting colors fails', async () => {
    using consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined)
    const settings = createSettings({ background: '#123456' })
    mocks.resetColors.mockRejectedValueOnce(new Error('theme failed'))
    document.documentElement.style.setProperty('--background', '#123456')
    const setSettings = vi.fn()
    const { result } = renderHook(() => useColorSettings(settings, setSettings))

    let applied = true
    await act(async () => {
      applied = await result.current.handleResetColors()
    })

    expect(applied).toBe(false)
    expect(setSettings).not.toHaveBeenCalled()
    expect(mocks.setTheme).not.toHaveBeenCalled()
    expect(
      document.documentElement.style.getPropertyValue('--background'),
    ).toBe('#123456')
    expect(mocks.toastError).toHaveBeenCalledWith('options.color.resetError')
    expect(consoleError).toHaveBeenCalledWith(
      'カラーリセットエラー:',
      expect.any(Error),
    )
  })
})
