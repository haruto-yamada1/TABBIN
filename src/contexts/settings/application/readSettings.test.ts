import { describe, expect, it, vi } from 'vitest'

import {
  classifyStoredSettings,
  requireVerifiedSettings,
} from '@/contexts/settings/public-api'

describe('settings read contract', () => {
  const policy = {
    isValid: (value: unknown) => value === 'valid',
    normalize: (value: unknown) => (value === 'valid' ? 'stored' : 'default'),
  }

  it('separates missing, invalid and available settings', () => {
    expect(classifyStoredSettings(undefined, policy)).toStrictEqual({
      status: 'missing',
      settings: 'default',
    })
    expect(classifyStoredSettings('valid', policy)).toStrictEqual({
      status: 'available',
      settings: 'stored',
    })
    expect(classifyStoredSettings(null, policy)).toStrictEqual({
      status: 'invalid',
    })
  })

  it.each(['invalid', 'unavailable'] as const)('rejects %s', (status) => {
    const error = new Error(status)
    const createError = vi.fn(() => error)
    expect(() => requireVerifiedSettings({ status }, createError)).toThrow(
      error,
    )
    expect(createError).toHaveBeenCalledWith(status)
  })

  it.each(['available', 'missing'] as const)(
    'accepts verified %s',
    (status) => {
      expect(
        requireVerifiedSettings(
          { status, settings: 'verified' },
          () => new Error('verified settings required'),
        ),
      ).toBe('verified')
    },
  )
})
