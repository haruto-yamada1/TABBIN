import { expect, it, vi } from 'vitest'

import {
  DARK_VIVID_COLORS,
  HIGH_CONTRAST_COLORS,
} from '@/constants/colorPresets'
import { createDefaultSettings } from '@/contexts/settings/domain/defaultSettings'

import { createOptionsActions } from './editOptions'

const defaultSettings = createDefaultSettings(
  {
    confirmDeleteAll: false,
    confirmDeleteEach: false,
    openAllInNewWindow: false,
    protectFavoriteFromAutoRemoval: true,
    removeTabAfterExternalDrop: false,
    removeTabAfterOpen: true,
    focusExistingOpenTab: false,
  },
  [],
  { id: 'prompt', template: 'test' },
)

it('merges only the changed setting and waits for persistence before resetting the theme', async () => {
  const readCurrent = async () => ({
    ...defaultSettings,
    colors: { other: 'unchanged' },
  })
  const save = vi.fn(async () => {})
  const resetTheme = vi.fn(async () => {})
  const actions = createOptionsActions({ readCurrent, save, resetTheme })
  const result = await actions.setColor('custom', 'blue')
  expect(result.colors).toEqual({ other: 'unchanged', custom: 'blue' })
  save.mockRejectedValueOnce(new Error('write failed'))
  await expect(actions.resetColors()).rejects.toThrow('write failed')
  expect(resetTheme).not.toHaveBeenCalled()
  resetTheme.mockRejectedValueOnce(new Error('theme failed'))
  await expect(actions.resetColors()).rejects.toThrow('theme failed')
  expect(save).toHaveBeenLastCalledWith({ ...defaultSettings, colors: {} })
})

it('saves all preset colors once while preserving other settings', async () => {
  const readCurrent = vi.fn(async () => ({
    ...defaultSettings,
    autoDeletePeriod: 'never' as const,
    colors: { custom: '#000000' },
  }))
  const save = vi.fn(async () => {})
  const resetTheme = vi.fn(async () => {})
  const actions = createOptionsActions({ readCurrent, save, resetTheme })

  const result = await actions.applyColorPreset(DARK_VIVID_COLORS)

  expect(readCurrent).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledWith({
    ...defaultSettings,
    autoDeletePeriod: 'never',
    colors: DARK_VIVID_COLORS,
  })
  expect(result).toEqual({
    ...defaultSettings,
    autoDeletePeriod: 'never',
    colors: DARK_VIVID_COLORS,
  })
  expect(resetTheme).not.toHaveBeenCalled()
})

it('rejects a preset save failure without resetting the theme', async () => {
  const readCurrent = vi.fn(async () => defaultSettings)
  const save = vi.fn(async () => {
    throw new Error('write failed')
  })
  const resetTheme = vi.fn(async () => {})
  const actions = createOptionsActions({ readCurrent, save, resetTheme })

  await expect(actions.applyColorPreset(HIGH_CONTRAST_COLORS)).rejects.toThrow(
    'write failed',
  )
  expect(save).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledWith({
    ...defaultSettings,
    colors: HIGH_CONTRAST_COLORS,
  })
  expect(resetTheme).not.toHaveBeenCalled()
})
