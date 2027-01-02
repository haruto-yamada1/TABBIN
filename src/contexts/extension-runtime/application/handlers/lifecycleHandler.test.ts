import { afterEach, describe, expect, it, vi } from 'vitest'

import type { RuntimeLogger } from '@/contexts/extension-runtime/application/ports/RuntimeLoggerPort'

import { createLifecycleHandlers } from './lifecycleHandler'

const logger: RuntimeLogger = {
  debug: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}

const createHandlers = (
  storageValues: Record<string, unknown> = {},
  startupSettings: { pinStartupPage?: boolean; startupPageMode?: string } = {
    pinStartupPage: false,
    startupPageMode: 'foreground',
  },
) => {
  const storageSet = vi.fn(async () => {})
  const deps = {
    getManifestVersion: () => '9.9.9',
    getStorageLocal: () => ({
      get: async (defaults: {
        changelogShown: boolean
        seenVersion: string
      }) => ({
        changelogShown:
          typeof storageValues.changelogShown === 'boolean'
            ? storageValues.changelogShown
            : defaults.changelogShown,
        seenVersion:
          typeof storageValues.seenVersion === 'string'
            ? storageValues.seenVersion
            : defaults.seenVersion,
      }),
      set: storageSet,
    }),
    initializeUserSettingsForInstall: vi.fn(async () => {}),
    legacyStartupSettings: {
      pinStartupPage: false,
      startupPageMode: 'background',
    },
    logger,
    openChangelogPage: vi.fn(async () => {}),
    openSavedTabsPage: vi.fn(async () => 1),
    reconcileContextMenus: vi.fn(async () => {}),
    repairSavedTabsOrder: vi.fn(async () => false),
    requireUserSettingsForStartup: vi.fn(async () => startupSettings),
  }
  return { deps, handlers: createLifecycleHandlers(deps), storageSet }
}

describe('lifecycleHandler', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('install時は初期設定・保存済みタブ表示・既読記録を行う', async () => {
    const { deps, handlers, storageSet } = createHandlers()
    await handlers.handleInstalled({ reason: 'install' })
    expect(deps.reconcileContextMenus).toHaveBeenCalledWith({ reset: true })
    expect(deps.initializeUserSettingsForInstall).toHaveBeenCalledOnce()
    expect(deps.openSavedTabsPage).toHaveBeenCalledWith({
      automatic: { active: true, pinned: false },
    })
    expect(storageSet).toHaveBeenCalledWith({
      changelogShown: true,
      seenVersion: '9.9.9',
    })
  })

  it('install時の初期設定失敗は pending として記録し表示は続ける', async () => {
    const { deps, handlers, storageSet } = createHandlers()
    deps.initializeUserSettingsForInstall.mockRejectedValueOnce(
      new Error('settings down'),
    )
    await handlers.handleInstalled({ reason: 'install' })
    expect(deps.openSavedTabsPage).toHaveBeenCalledOnce()
    expect(storageSet).toHaveBeenCalledWith(
      expect.objectContaining({ userSettingsInstallPending: true }),
    )
  })

  it('update時は未表示の新バージョンだけ changelog を開く', async () => {
    const { deps, handlers } = createHandlers({
      changelogShown: false,
      seenVersion: '1.0.0',
    })
    await handlers.handleInstalled({ reason: 'update' })
    expect(deps.openChangelogPage).toHaveBeenCalledOnce()
    const { deps: deps2, handlers: handlers2 } = createHandlers({
      changelogShown: true,
      seenVersion: '9.9.9',
    })
    await handlers2.handleInstalled({ reason: 'update' })
    expect(deps2.openChangelogPage).not.toHaveBeenCalled()
  })

  it.each([
    { calls: 1, reason: 'update' },
    { calls: 0, reason: 'install' },
    { calls: 0, reason: 'chrome_update' },
  ])(
    '$reason では並び順の修復を $calls 回呼ぶ (#1316)',
    async ({ calls, reason }) => {
      const { deps, handlers } = createHandlers()
      await handlers.handleInstalled({ reason })
      await handlers.handleStartup()
      expect(deps.repairSavedTabsOrder).toHaveBeenCalledTimes(calls)
    },
  )

  it('update時は変更履歴を開けなくても並び順を直し、直したときだけ記録する', async () => {
    const { deps, handlers } = createHandlers({ seenVersion: '1.0.0' })
    await handlers.handleInstalled({ reason: 'update' })
    expect(logger.info).not.toHaveBeenCalled()

    deps.openChangelogPage.mockRejectedValueOnce(new Error('no window'))
    deps.repairSavedTabsOrder.mockResolvedValueOnce(true)
    await handlers.handleInstalled({ reason: 'update' })
    expect(logger.info).toHaveBeenCalledExactlyOnceWith(
      'background_saved_tabs_order_repaired',
    )
  })

  it('並び順を直せなくても更新の処理は終わり、失敗を記録する', async () => {
    const { deps, handlers, storageSet } = createHandlers()
    const error = new Error('database unavailable')
    deps.repairSavedTabsOrder.mockRejectedValueOnce(error)
    await expect(
      handlers.handleInstalled({ reason: 'update' }),
    ).resolves.toBeUndefined()
    expect(storageSet).toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledWith(
      'background_saved_tabs_order_repair_failed',
      error,
    )
  })

  it('install / update 以外では storage へ触れない', async () => {
    const { deps, handlers } = createHandlers()
    await handlers.handleInstalled({ reason: 'chrome_update' })
    expect(deps.initializeUserSettingsForInstall).not.toHaveBeenCalled()
    expect(deps.openSavedTabsPage).not.toHaveBeenCalled()
  })

  it('startup時は設定に従って保存済みタブを開き、offでは開かない', async () => {
    const { deps, handlers } = createHandlers()
    await handlers.handleStartup()
    expect(deps.openSavedTabsPage).toHaveBeenCalledWith({
      automatic: { active: true, pinned: false },
    })
    const { deps: depsOff, handlers: handlersOff } = createHandlers(
      {},
      { startupPageMode: 'off' },
    )
    await handlersOff.handleStartup()
    expect(depsOff.openSavedTabsPage).not.toHaveBeenCalled()
  })
})
