/**
 * Background script - メインエントリーポイント
 * リファクタリング後のモジュラー構造
 */

import { browser } from 'wxt/browser'
import { defineBackground } from 'wxt/utils/define-background'

import { getPersistenceBootstrapRuntime } from '@/app/composition/persistenceBootstrap'
import {
  registerExpiredTabsAlarmListener,
  setupExpiredTabsCheckAlarm,
  setupExpiredUrlRecoveryPurgeAlarm,
} from '@/lib/background/alarm-notification'
import { registerCapturePreviewCleanup } from '@/lib/background/capture-preview'
// 分離したモジュールをインポート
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
  registerLinkCaptureLifecycle()
  registerCapturePreviewCleanup()
  registerContextMenuClickListener()
  registerContextMenuSettingsListener()
  // 拡張機能インストール・更新時の処理
  // eslint-disable-next-line typescript/no-misused-promises
  chrome.runtime.onInstalled.addListener(async (details) => {
    if (details.reason === 'install' || details.reason === 'update') {
      // A definition change may remove old IDs. Ordinary worker wakes never
      // remove menus, which persist in Chrome but not Firefox's persistent MV2.
      void reconcileContextMenus({ reset: true })
    }
    const manifestVersion = chrome.runtime.getManifest().version

    try {
      if (details.reason !== 'install' && details.reason !== 'update') {
        return
      }
      const storageLocal = getChromeStorageLocal()
      if (!storageLocal) {
        throw new Error('Extension storage is unavailable')
      }
      if (details.reason === 'install') {
        let userSettingsInstallPending = false
        try {
          await initializeUserSettingsForInstall()
        } catch (error) {
          userSettingsInstallPending = true
          logger.error('background_initial_settings_failed', error)
        }
        await openSavedTabsPage({
          automatic: { active: true, pinned: false },
        })
        await storageLocal.set({
          changelogShown: true,
          seenVersion: manifestVersion,
          ...(userSettingsInstallPending ? { userSettingsInstallPending } : {}),
        })
      } else {
        // バージョンアップ時に変更点を表示（一度だけ）
        const items = await storageLocal.get({
          changelogShown: false,
          seenVersion: '',
        })

        if (items.seenVersion !== manifestVersion && !items.changelogShown) {
          // まだ表示していない場合のみ開く
          await browser.tabs.create({
            url: browser.runtime.getURL('/changelog.html'),
            active: false,
          })
          await storageLocal.set({
            changelogShown: true, // 表示したことをマークする
            seenVersion: manifestVersion,
          })
          logger.debug('background_changelog_displayed')
        }
        if (items.seenVersion !== manifestVersion && items.changelogShown) {
          // ただしバージョンは更新する
          await storageLocal.set({ seenVersion: manifestVersion })
          logger.debug('background_changelog_already_displayed')
        }
      }
    } catch (error) {
      logger.error('background_install_update_failed', error)
    }
  })

  // Read the latest stored policy on each browser startup.
  // eslint-disable-next-line typescript/no-misused-promises
  chrome.runtime.onStartup.addListener(async () => {
    try {
      const {
        startupPageMode = legacyStartupSettings.startupPageMode,
        pinStartupPage = legacyStartupSettings.pinStartupPage,
      } = await requireUserSettingsForStartup()
      if (startupPageMode !== 'off') {
        logger.debug('background_saved_tabs_open_started')
        await openSavedTabsPage({
          automatic: {
            active: startupPageMode === 'foreground',
            pinned: pinStartupPage,
          },
        })
      }
    } catch (error) {
      logger.error('background_saved_tabs_open_failed', error)
    }
  })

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
