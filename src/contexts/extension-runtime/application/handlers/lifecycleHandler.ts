/**
 * Background の install / startup ライフサイクル handler。
 * entrypoint はイベント登録と依存の配線だけを行い、install 時の初期設定・
 * 保存済みタブページ表示・changelog 表示の判断はここへ集約する。
 */
import type { RuntimeLogger } from '@/contexts/extension-runtime/application/ports/RuntimeLoggerPort'

/** lifecycle handler が使う storage の最小契約。 */
export type LifecycleStorage = {
  readonly get: (defaults: {
    changelogShown: boolean
    seenVersion: string
  }) => Promise<{ changelogShown: boolean; seenVersion: string }>
  readonly set: (values: Record<string, unknown>) => Promise<void>
}

/** lifecycle handler の依存。 */
export type LifecycleHandlerDeps = {
  readonly getManifestVersion: () => string
  readonly getStorageLocal: () => LifecycleStorage | undefined
  readonly initializeUserSettingsForInstall: () => Promise<unknown>
  readonly legacyStartupSettings: {
    readonly pinStartupPage: boolean
    readonly startupPageMode: string
  }
  readonly logger: RuntimeLogger
  readonly openChangelogPage: () => Promise<unknown>
  readonly openSavedTabsPage: (input: {
    automatic: { active: boolean; pinned: boolean }
  }) => Promise<unknown>
  readonly reconcileContextMenus: (input: {
    reset: boolean
  }) => Promise<void> | void
  /** 番号が重なった並び順を直す。書き込んだときだけ true を返す。 */
  readonly repairSavedTabsOrder: () => Promise<boolean>
  readonly requireUserSettingsForStartup: () => Promise<{
    readonly pinStartupPage?: boolean | undefined
    readonly startupPageMode?: string | undefined
  }>
}

/** lifecycle handler 集合。 */
export type LifecycleHandlers = {
  readonly handleInstalled: (details: { reason: string }) => Promise<void>
  readonly handleStartup: () => Promise<void>
}

/** 修復できなくても更新は続ける。保存内容は変わらず、次の更新でまた試す。 */
const repairOrderAfterUpdate = async ({
  logger,
  repairSavedTabsOrder,
}: LifecycleHandlerDeps): Promise<void> => {
  try {
    if (await repairSavedTabsOrder()) {
      logger.info('background_saved_tabs_order_repaired')
    }
  } catch (error) {
    logger.error('background_saved_tabs_order_repair_failed', error)
  }
}

/** lifecycle handler を依存注入で生成する。 */
export const createLifecycleHandlers = (
  deps: LifecycleHandlerDeps,
): LifecycleHandlers => ({
  handleInstalled: async (details) => {
    if (details.reason === 'install' || details.reason === 'update') {
      // A definition change may remove old IDs. Ordinary worker wakes never
      // remove menus, which persist in Chrome but not Firefox's persistent MV2.
      void deps.reconcileContextMenus({ reset: true })
    }
    const manifestVersion = deps.getManifestVersion()
    try {
      if (details.reason !== 'install' && details.reason !== 'update') {
        return
      }
      const storageLocal = deps.getStorageLocal()
      if (!storageLocal) {
        throw new Error('Extension storage is unavailable')
      }
      if (details.reason === 'install') {
        let userSettingsInstallPending = false
        try {
          await deps.initializeUserSettingsForInstall()
        } catch (error) {
          userSettingsInstallPending = true
          deps.logger.error('background_initial_settings_failed', error)
        }
        await deps.openSavedTabsPage({
          automatic: { active: true, pinned: false },
        })
        await storageLocal.set({
          changelogShown: true,
          seenVersion: manifestVersion,
          ...(userSettingsInstallPending ? { userSettingsInstallPending } : {}),
        })
      } else {
        const items = await storageLocal.get({
          changelogShown: false,
          seenVersion: '',
        })
        if (items.seenVersion !== manifestVersion && !items.changelogShown) {
          await deps.openChangelogPage()
          await storageLocal.set({
            changelogShown: true,
            seenVersion: manifestVersion,
          })
          deps.logger.debug('background_changelog_displayed')
        }
        if (items.seenVersion !== manifestVersion && items.changelogShown) {
          await storageLocal.set({ seenVersion: manifestVersion })
          deps.logger.debug('background_changelog_already_displayed')
        }
      }
    } catch (error) {
      deps.logger.error('background_install_update_failed', error)
    }
    if (details.reason === 'update') {
      await repairOrderAfterUpdate(deps)
    }
  },
  handleStartup: async () => {
    try {
      const {
        startupPageMode = deps.legacyStartupSettings.startupPageMode,
        pinStartupPage = deps.legacyStartupSettings.pinStartupPage,
      } = await deps.requireUserSettingsForStartup()
      if (startupPageMode !== 'off') {
        deps.logger.debug('background_saved_tabs_open_started')
        await deps.openSavedTabsPage({
          automatic: {
            active: startupPageMode === 'foreground',
            pinned: pinStartupPage,
          },
        })
      }
    } catch (error) {
      deps.logger.error('background_saved_tabs_open_failed', error)
    }
  },
})
