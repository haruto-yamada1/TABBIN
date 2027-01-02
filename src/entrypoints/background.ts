/**
 * Background script - メインエントリーポイント
 * イベント登録と DI の配線のみを行い、install / startup の判断は
 * Extension Runtime の lifecycle handler へ委譲する。
 */

import { browser } from 'wxt/browser'
import { defineBackground } from 'wxt/utils/define-background'

import { getPersistenceBootstrapRuntime } from '@/app/composition/persistenceBootstrap'
import { repairSavedTabsOrderAfterUpdate } from '@/app/composition/persistenceRepair'
import { createLifecycleHandlers } from '@/contexts/extension-runtime/public-api'
import {
  registerExpiredTabsAlarmListener,
  setupExpiredTabsCheckAlarm,
  setupExpiredUrlRecoveryPurgeAlarm,
} from '@/lib/background/alarm-notification'
import { registerAutoRemoveOpenTabs } from '@/lib/background/auto-remove-open-tabs'
import { registerCapturePreviewCleanup } from '@/lib/background/capture-preview'
import {
  reconcileContextMenus,
  registerContextMenuClickListener,
  registerContextMenuSettingsListener,
} from '@/lib/background/context-menu'
import { handleExtensionActionClick } from '@/lib/background/extension-actions'
import { registerLinkCaptureLifecycle } from '@/lib/background/link-capture-lifecycle'
import { setupMessageListener } from '@/lib/background/message-handler'
import {
  reconcileReviewReminderAlarm,
  registerReviewReminderListeners,
} from '@/lib/background/review-reminders'
import { registerSavedTabTitleIndicator } from '@/lib/background/saved-tab-title-indicator'
import { openSavedTabsPage } from '@/lib/background/saved-tabs-page'
import { getChromeStorageLocal } from '@/lib/browser/chrome-storage'
import { logger } from '@/lib/logging/logger'
import {
  initializeUserSettingsForInstall,
  legacyStartupSettings,
  requireUserSettingsForStartup,
} from '@/lib/storage/settings'

const MANIFEST_V2 = 2

export default defineBackground(() => {
  // MV3 wake events must be registered before the first asynchronous bootstrap.
  registerExpiredTabsAlarmListener()
  registerReviewReminderListeners()
  registerSavedTabTitleIndicator()
  registerAutoRemoveOpenTabs()
  registerLinkCaptureLifecycle()
  registerCapturePreviewCleanup()
  registerContextMenuClickListener()
  registerContextMenuSettingsListener()

  const lifecycle = createLifecycleHandlers({
    getManifestVersion: () => chrome.runtime.getManifest().version,
    getStorageLocal: () => {
      const storageLocal = getChromeStorageLocal()
      if (!storageLocal) {
        return undefined
      }
      return {
        get: async (defaults: {
          changelogShown: boolean
          seenVersion: string
        }) => {
          const items = await storageLocal.get(defaults)
          return {
            changelogShown: items.changelogShown === true,
            seenVersion:
              typeof items.seenVersion === 'string' ? items.seenVersion : '',
          }
        },
        set: async (values: Record<string, unknown>) => {
          await storageLocal.set(values)
        },
      }
    },
    initializeUserSettingsForInstall,
    legacyStartupSettings,
    logger,
    openChangelogPage: async () => {
      await browser.tabs.create({
        url: browser.runtime.getURL('/changelog.html'),
        active: false,
      })
    },
    openSavedTabsPage,
    reconcileContextMenus,
    repairSavedTabsOrder: repairSavedTabsOrderAfterUpdate,
    requireUserSettingsForStartup,
  })

  // 拡張機能インストール・更新時の処理
  // eslint-disable-next-line typescript/no-misused-promises
  chrome.runtime.onInstalled.addListener(lifecycle.handleInstalled)

  // Read the latest stored policy on each browser startup.
  // eslint-disable-next-line typescript/no-misused-promises
  chrome.runtime.onStartup.addListener(lifecycle.handleStartup)

  void reconcileContextMenus()
  // IndexedDBのschemaとintegrityを確認してから定期処理を開始する。
  void (async () => {
    try {
      const runtime = getPersistenceBootstrapRuntime()
      await runtime.bootstrap.ready()
      const recovery = runtime.recovery.getSnapshot()
      if (recovery.status === 'unavailable') {
        logger.warn('background_persistence_unavailable', {
          errorCode: recovery.errorCode,
        })
      } else {
        logger.debug('background_persistence_ready')
      }

      // 期限切れタブのチェック用アラームを設定
      await setupExpiredTabsCheckAlarm()
      void setupExpiredUrlRecoveryPurgeAlarm()
      await reconcileReviewReminderAlarm()
    } catch (error) {
      logger.error('background_initialization_failed', error)
    }
  })()

  // ブラウザアクション（拡張機能アイコン）クリック時の処理
  const toolbarAction =
    chrome.runtime.getManifest().manifest_version === MANIFEST_V2
      ? chrome.browserAction
      : chrome.action
  // eslint-disable-next-line typescript/no-misused-promises
  toolbarAction.onClicked.addListener(handleExtensionActionClick)

  // メッセージリスナーを設定
  setupMessageListener()

  // Native tab events cannot prove which drag or link activation opened a URL.
  // Saved URL removal requires an explicit open use-case or confirmed DOM drop.
})
