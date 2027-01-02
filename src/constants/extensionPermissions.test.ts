import { describe, expect, it } from 'vitest'

import {
  PRODUCTION_EXTENSION_PERMISSIONS,
  PRODUCTION_CHROME_EXTENSION_PERMISSIONS,
} from './extensionPermissions'

describe('production extension permission policy', () => {
  it('only Chrome adds sidePanel to the shared permissions', () => {
    expect(PRODUCTION_CHROME_EXTENSION_PERMISSIONS).toEqual([
      ...PRODUCTION_EXTENSION_PERMISSIONS,
      'sidePanel',
    ])
  })

  it('allows only the reviewed permissions including persistence durability', () => {
    expect(PRODUCTION_EXTENSION_PERMISSIONS).toEqual([
      'alarms',
      'tabs',
      'storage',
      'contextMenus',
      'notifications',
      'unlimitedStorage',
    ])
    expect(new Set(PRODUCTION_EXTENSION_PERMISSIONS).size).toBe(
      PRODUCTION_EXTENSION_PERMISSIONS.length,
    )
  })
})
