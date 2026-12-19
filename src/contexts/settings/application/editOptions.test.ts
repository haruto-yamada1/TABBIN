import { expect, it, vi } from 'vitest'

import { defaultSettings } from '@/contexts/settings/domain/defaultSettings'

import { createOptionsActions } from './editOptions'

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
