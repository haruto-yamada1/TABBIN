import { SAVED_TAB_TITLE_ORIGINS } from './savedTabTitleIndicator.ts'

export const PRODUCTION_EXTENSION_PERMISSIONS = [
  'alarms',
  'tabs',
  'storage',
  'contextMenus',
  'notifications',
  'unlimitedStorage',
] as const
// WXT adds this permission when it discovers the MV3 sidepanel entrypoint.
export const PRODUCTION_CHROME_EXTENSION_PERMISSIONS = [
  ...PRODUCTION_EXTENSION_PERMISSIONS,
  'sidePanel',
] as const
export const PRODUCTION_OPTIONAL_EXTENSION_PERMISSIONS = ['scripting'] as const
export const PRODUCTION_OPTIONAL_HOST_PERMISSIONS = SAVED_TAB_TITLE_ORIGINS
