/**
 * コンテキストメニュー管理モジュール
 */

import { getBackgroundMessage } from '@/lib/background/i18n'
import { getChromeGlobal, isObjectLike } from '@/lib/browser/chrome-global'
import { openSidePanel } from '@/lib/browser/side-panel'
import { logger } from '@/lib/logging/logger'
import type { ContextMenuId } from '@/types/background'

import {
  handleSaveAllWindowsTabs,
  handleSaveAllWindowsTabsOnly,
  handleSaveCurrentTab,
  handleSaveCurrentTabOnly,
  handleSaveLink,
  handleSaveSameDomainTabs,
  handleSaveSameDomainTabsOnly,
  handleSaveSelectedTabs,
  handleSaveSelectedTabsOnly,
  handleSaveWindowTabs,
  handleSaveWindowTabsOnly,
} from './extension-actions'
import { openSavedTabsPage } from './saved-tabs-page'

type ContextMenuChrome = {
  contextMenus?: Partial<Omit<typeof chrome.contextMenus, 'onClicked'>> & {
    onClicked?: Partial<typeof chrome.contextMenus.onClicked>
  }
  storage?: { onChanged?: Partial<typeof chrome.storage.onChanged> }
}
const getMenuChrome = () =>
  getChromeGlobal((value): value is ContextMenuChrome => isObjectLike(value))

type MenuItem = chrome.contextMenus.CreateProperties & { id: ContextMenuId }

const getMenuItems = async (): Promise<MenuItem[]> => {
  const [
    saveLinkToTabbin,
    openSavedTabs,
    openPanel,
    saveCurrentTab,
    saveAllTabs,
    saveSameDomainTabs,
    saveAllWindowsTabs,
    saveCurrentTabOnly,
    saveAllTabsOnly,
    saveSameDomainTabsOnly,
    saveAllWindowsTabsOnly,
    saveSelectedTabs,
    saveSelectedTabsOnly,
  ] = await Promise.all([
    getBackgroundMessage('background.contextMenu.saveLinkToTabbin'),
    getBackgroundMessage('background.contextMenu.openSavedTabs'),
    getBackgroundMessage('background.contextMenu.openSidePanel'),
    getBackgroundMessage('background.contextMenu.saveCurrentTab'),
    getBackgroundMessage('background.contextMenu.saveAllTabs'),
    getBackgroundMessage('background.contextMenu.saveSameDomainTabs'),
    getBackgroundMessage('background.contextMenu.saveAllWindowsTabs'),
    getBackgroundMessage('background.contextMenu.saveCurrentTabOnly'),
    getBackgroundMessage('background.contextMenu.saveAllTabsOnly'),
    getBackgroundMessage('background.contextMenu.saveSameDomainTabsOnly'),
    getBackgroundMessage('background.contextMenu.saveAllWindowsTabsOnly'),
    getBackgroundMessage('background.contextMenu.saveSelectedTabs'),
    getBackgroundMessage('background.contextMenu.saveSelectedTabsOnly'),
  ])
  const toolbarContext =
    chrome.runtime.getManifest().manifest_version === 2
      ? 'browser_action'
      : 'action'
  return [
    {
      contexts: ['link'],
      id: 'saveLinkToTabbin',
      title: saveLinkToTabbin,
    },
    {
      contexts: ['page'],
      id: 'openSavedTabs',
      title: openSavedTabs,
    },
    {
      contexts: [toolbarContext],
      id: 'openSidePanel',
      title: openPanel,
    },
    {
      contexts: ['page'],
      id: 'sepOpenSavedTabs',
      title: '',
      type: 'separator',
    },
    {
      contexts: ['page'],
      id: 'saveCurrentTab',
      title: saveCurrentTab,
    },
    {
      contexts: ['page', toolbarContext],
      id: 'saveAllTabs',
      title: saveAllTabs,
    },
    {
      contexts: ['page'],
      id: 'saveSameDomainTabs',
      title: saveSameDomainTabs,
    },
    {
      contexts: ['page', toolbarContext],
      id: 'saveAllWindowsTabs',
      title: saveAllWindowsTabs,
    },
    {
      contexts: ['page'],
      id: 'sepSaveOnly',
      title: '',
      type: 'separator',
    },
    {
      contexts: ['page'],
      id: 'saveCurrentTabOnly',
      title: saveCurrentTabOnly,
    },
    {
      contexts: ['page'],
      id: 'saveAllTabsOnly',
      title: saveAllTabsOnly,
    },
    {
      contexts: ['page'],
      id: 'saveSameDomainTabsOnly',
      title: saveSameDomainTabsOnly,
    },
    {
      contexts: ['page'],
      id: 'saveAllWindowsTabsOnly',
      title: saveAllWindowsTabsOnly,
    },
    {
      contexts: [toolbarContext],
      id: 'saveSelectedTabs',
      title: saveSelectedTabs,
    },
    {
      contexts: [toolbarContext],
      id: 'saveSelectedTabsOnly',
      title: saveSelectedTabsOnly,
    },
  ]
}

const updateOrCreateMenu = async (item: MenuItem): Promise<void> =>
  new Promise((resolve, reject) => {
    const { id, ...properties } = item
    chrome.contextMenus.update(id, properties, () => {
      // Chrome has no getAll(). A missing ID is recovered by creating the same
      // stable ID; other failures (including duplicates) are consumed below.
      if (!chrome.runtime.lastError) {
        resolve()
        return
      }
      try {
        chrome.contextMenus.create(item, () => {
          if (chrome.runtime.lastError) {
            reject(new Error('Context menu creation failed'))
          } else {
            resolve()
          }
        })
      } catch (error) {
        reject(new Error('Context menu creation failed', { cause: error }))
      }
    })
  })

const removeMenus = async (): Promise<void> =>
  new Promise((resolve, reject) => {
    chrome.contextMenus.removeAll(() => {
      if (chrome.runtime.lastError) {
        reject(new Error('Context menu removal failed'))
      } else {
        resolve()
      }
    })
  })

let reconciliation = Promise.resolve()

/** Serialize install/update and settings events, recovering partial failures. */
const reconcileContextMenus = async (
  options: { reset?: boolean } = {},
): Promise<void> => {
  reconciliation = reconciliation
    .then(async () => {
      const menus = getMenuChrome()?.contextMenus
      if (
        typeof menus?.update !== 'function' ||
        typeof menus.create !== 'function' ||
        (options.reset && typeof menus.removeAll !== 'function')
      ) {
        logger.warn('background_context_menu_api_unavailable')
        return
      }
      // Resolve translations before a deliberate install/update reset.
      const items = await getMenuItems()
      if (options.reset) {
        await removeMenus()
      }
      const failures: unknown[] = []
      // Creation shares browser insertion order: observe each callback before
      // starting the next item, while isolating individual item failures.
      let pendingItem = Promise.resolve()
      for (const item of items) {
        pendingItem = pendingItem.then(async () => {
          try {
            await updateOrCreateMenu(item)
          } catch (error) {
            failures.push(error)
          }
        })
      }
      await pendingItem
      if (failures.length > 0) {
        throw new AggregateError(failures, 'Context menu reconciliation failed')
      }
    })
    .catch((error: unknown) => {
      logger.error('background_context_menu_reconciliation_failed', error)
    })
  return reconciliation
}

const dispatchMenuClick = async (
  info: chrome.contextMenus.OnClickData,
  windowId: number | undefined,
): Promise<void> => {
  try {
    switch (info.menuItemId) {
      case 'saveLinkToTabbin': {
        await handleSaveLink(info.linkUrl)
        break
      }
      case 'saveCurrentTab': {
        await handleSaveCurrentTab()
        break
      }
      case 'saveAllTabs': {
        await handleSaveWindowTabs({ preview: 'always', windowId })
        break
      }
      case 'saveSameDomainTabs': {
        await handleSaveSameDomainTabs()
        break
      }
      case 'saveAllWindowsTabs': {
        await handleSaveAllWindowsTabs({ preview: 'always', windowId })
        break
      }
      case 'saveCurrentTabOnly': {
        await handleSaveCurrentTabOnly()
        break
      }
      case 'saveAllTabsOnly': {
        await handleSaveWindowTabsOnly(windowId)
        break
      }
      case 'saveSameDomainTabsOnly': {
        await handleSaveSameDomainTabsOnly()
        break
      }
      case 'saveAllWindowsTabsOnly': {
        await handleSaveAllWindowsTabsOnly()
        break
      }
      case 'saveSelectedTabs': {
        await handleSaveSelectedTabs(windowId)
        break
      }
      case 'saveSelectedTabsOnly': {
        await handleSaveSelectedTabsOnly(windowId)
        break
      }
      case 'openSavedTabs': {
        await openSavedTabsPage()
        break
      }
      default: {
        break
      }
    }
  } catch (error) {
    logger.error('background_context_menu_action_failed', error)
  }
}

const handleMenuClick = (
  info: chrome.contextMenus.OnClickData,
  tab?: chrome.tabs.Tab,
): void => {
  if (info.menuItemId === 'openSidePanel') {
    // Keep the browser's user gesture and target the tab that owns the menu.
    void openSidePanel(tab)
      .then(async (opened) => {
        if (!opened) {
          await openSavedTabsPage({ closeDuplicates: false })
        }
      })
      .catch((error: unknown) => {
        logger.error('background_context_menu_action_failed', error)
      })
    return
  }
  void dispatchMenuClick(info, tab?.windowId)
}

/** MV3 wake subscriptions must be synchronous and independent of all I/O. */
const registerContextMenuClickListener = (): void => {
  try {
    const clicked = getMenuChrome()?.contextMenus?.onClicked
    if (
      typeof clicked?.hasListener !== 'function' ||
      typeof clicked.addListener !== 'function'
    ) {
      logger.warn('background_context_menu_api_unavailable')
      return
    }
    if (!clicked.hasListener(handleMenuClick)) {
      clicked.addListener(handleMenuClick)
    }
  } catch (error) {
    logger.error('background_context_menu_listener_failed', error)
  }
}

const storedLanguage = (value: unknown): unknown =>
  typeof value === 'object' && value !== null && 'language' in value
    ? value.language
    : undefined

const handleSettingsChanged = (
  changes: Record<string, chrome.storage.StorageChange>,
  area: string,
): void => {
  const settings = changes.userSettings
  if (
    area === 'local' &&
    settings &&
    storedLanguage(settings.oldValue) !== storedLanguage(settings.newValue)
  ) {
    void reconcileContextMenus()
  }
}

const registerContextMenuSettingsListener = (): void => {
  try {
    const changed = getMenuChrome()?.storage?.onChanged
    if (
      typeof changed?.hasListener === 'function' &&
      typeof changed.addListener === 'function' &&
      !changed.hasListener(handleSettingsChanged)
    ) {
      changed.addListener(handleSettingsChanged)
    }
  } catch (error) {
    logger.error('background_context_menu_settings_listener_failed', error)
  }
}

export {
  reconcileContextMenus,
  registerContextMenuClickListener,
  registerContextMenuSettingsListener,
}
