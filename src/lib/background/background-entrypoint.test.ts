import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocked = vi.hoisted(() => ({
  ready: vi.fn(async () => {}),
  registerExpiredTabsAlarmListener: vi.fn(),
  setupExpiredTabsCheckAlarm: vi.fn(),
  setupExpiredUrlRecoveryPurgeAlarm: vi.fn<() => Promise<void>>(),
  registerReviewReminderListeners: vi.fn(),
  registerAutoRemoveOpenTabs: vi.fn(),
  registerSavedTabTitleIndicator: vi.fn(),
  registerLinkCaptureLifecycle: vi.fn(),
  reconcileReviewReminderAlarm: vi.fn(async () => {}),
  repairSavedTabsOrderAfterUpdate: vi.fn(async () => false),
  registerContextMenuClickListener: vi.fn(),
  registerContextMenuSettingsListener: vi.fn(),
  reconcileContextMenus: vi.fn(async () => {}),
  handleExtensionActionClick: vi.fn(),
  setupMessageListener: vi.fn(),
  openSavedTabsPage: vi.fn(),
  logger: {
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}))
vi.mock(
  '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime',
  () => ({
    getPersistenceBootstrapRuntime: () => ({
      bootstrap: { ready: mocked.ready },
      recovery: { getSnapshot: () => ({ status: 'available' }) },
    }),
  }),
)
vi.mock('@/app/composition/persistenceRepair', () => ({
  repairSavedTabsOrderAfterUpdate: mocked.repairSavedTabsOrderAfterUpdate,
}))
vi.mock('wxt/browser', () => ({
  get browser() {
    return globalThis.chrome
  },
}))
vi.mock('wxt/utils/define-background', () => ({
  defineBackground: (setup: () => void) => {
    setup()
    return {}
  },
}))
vi.mock('@/lib/background/alarm-notification', () => ({
  registerExpiredTabsAlarmListener: mocked.registerExpiredTabsAlarmListener,
  setupExpiredTabsCheckAlarm: mocked.setupExpiredTabsCheckAlarm,
  setupExpiredUrlRecoveryPurgeAlarm: mocked.setupExpiredUrlRecoveryPurgeAlarm,
}))
vi.mock('@/lib/background/review-reminders', () => ({
  registerReviewReminderListeners: mocked.registerReviewReminderListeners,
  reconcileReviewReminderAlarm: mocked.reconcileReviewReminderAlarm,
}))
vi.mock('@/lib/background/link-capture-lifecycle', () => ({
  registerLinkCaptureLifecycle: mocked.registerLinkCaptureLifecycle,
}))
vi.mock('@/lib/background/auto-remove-open-tabs', () => ({
  registerAutoRemoveOpenTabs: mocked.registerAutoRemoveOpenTabs,
}))
vi.mock('@/lib/background/saved-tab-title-indicator', () => ({
  registerSavedTabTitleIndicator: mocked.registerSavedTabTitleIndicator,
}))
vi.mock('@/lib/background/context-menu', () => ({
  registerContextMenuClickListener: mocked.registerContextMenuClickListener,
  registerContextMenuSettingsListener:
    mocked.registerContextMenuSettingsListener,
  reconcileContextMenus: mocked.reconcileContextMenus,
}))
vi.mock('@/lib/background/extension-actions', () => ({
  handleExtensionActionClick: mocked.handleExtensionActionClick,
}))
vi.mock('@/lib/background/message-handler', () => ({
  setupMessageListener: mocked.setupMessageListener,
}))
vi.mock('@/lib/background/saved-tabs-page', () => ({
  openSavedTabsPage: mocked.openSavedTabsPage,
}))
vi.mock('@/lib/logging/logger', () => ({
  logger: mocked.logger,
}))
type InstalledListener = (details: {
  reason: 'install' | 'update' | 'chrome_update'
}) => void | Promise<void>
type StartupListener = () => void | Promise<void>
type ChromeHarness = {
  onInstalledListeners: InstalledListener[]
  onStartupListeners: StartupListener[]
  storageSet: ReturnType<typeof vi.fn>
  storageGet: ReturnType<
    typeof vi.fn<(keys?: unknown) => Promise<Record<string, unknown>>>
  >
  tabsCreate: ReturnType<typeof vi.fn>
  actionAddListener: ReturnType<typeof vi.fn>
  tabsOnCreatedAddListener: ReturnType<typeof vi.fn>
}
const createChromeHarness = (
  initialStorage: Record<string, unknown> = {},
  manifestVersion: 2 | 3 = 3,
): ChromeHarness => {
  const storage = {
    ...initialStorage,
  }
  const onInstalledListeners: InstalledListener[] = []
  const onStartupListeners: StartupListener[] = []

  const storageGet = vi.fn(async (keys?: unknown) => {
    if (keys === undefined) {
      return {
        ...storage,
      }
    }
    if (typeof keys === 'string') {
      return {
        [keys]: storage[keys],
      }
    }
    if (Array.isArray(keys)) {
      return Object.fromEntries(keys.map((key) => [key, storage[key]]))
    }
    if (typeof keys === 'object') {
      const defaults = keys as Record<string, unknown>
      const result: Record<string, unknown> = {}
      for (const [key, fallback] of Object.entries(defaults)) {
        result[key] = key in storage ? storage[key] : fallback
      }
      return result
    }
    return {}
  })

  const storageSet = vi.fn(async (next: Record<string, unknown>) => {
    Object.assign(storage, next)
  })
  const tabsCreate = vi.fn(
    async (createProperties: chrome.tabs.CreateProperties) => ({
      id: 100,
      ...createProperties,
    }),
  )
  const actionAddListener = vi.fn()
  const tabsOnCreatedAddListener = vi.fn()
  ;(
    globalThis as {
      chrome?: typeof chrome
    }
  ).chrome = {
    runtime: {
      getManifest: vi.fn(() => ({
        manifest_version: manifestVersion,
        version: '9.9.9',
      })),
      getURL: vi.fn(
        (path: string) =>
          `chrome-extension://tabbin/${path.replace(/^\//, '')}`,
      ),
      onInstalled: {
        addListener: vi.fn((listener: InstalledListener) => {
          onInstalledListeners.push(listener)
        }),
      },
      onStartup: {
        addListener: vi.fn((listener: StartupListener) => {
          onStartupListeners.push(listener)
        }),
      },
    },
    storage: {
      local: {
        get: storageGet,
        set: storageSet,
      },
    },
    tabs: {
      create: tabsCreate,
      update: vi.fn(),

      query: vi.fn(async () => []),
      get: vi.fn(),
      remove: vi.fn(),
      onCreated: {
        addListener: tabsOnCreatedAddListener,
      },
      onRemoved: { addListener: vi.fn() },
    },
    [manifestVersion === 2 ? 'browserAction' : 'action']: {
      onClicked: {
        addListener: actionAddListener,
      },
    },
  } as unknown as typeof chrome
  return {
    onInstalledListeners,
    onStartupListeners,
    storageSet,
    storageGet,
    tabsCreate,
    actionAddListener,
    tabsOnCreatedAddListener,
  }
}
const flushMicrotasks = async (): Promise<void> => {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}
type LoadBackgroundOptions = {
  manifestVersion?: 2 | 3
  initialStorage?: Record<string, unknown>
  clearAfterImport?: boolean
  setupMocks?: () => void
  dev?: boolean
}
const loadBackground = async (
  options: LoadBackgroundOptions = {},
): Promise<ChromeHarness> => {
  vi.resetModules()
  vi.clearAllMocks()
  if (options.dev !== undefined) {
    vi.stubEnv('DEV', options.dev)
  }
  mocked.openSavedTabsPage.mockResolvedValue(123)
  mocked.ready.mockResolvedValue(undefined)
  mocked.reconcileContextMenus.mockResolvedValue(undefined)
  mocked.setupExpiredTabsCheckAlarm.mockImplementation(() => {})
  mocked.setupExpiredUrlRecoveryPurgeAlarm.mockResolvedValue(undefined)
  mocked.setupMessageListener.mockImplementation(() => {})
  options.setupMocks?.()
  const harness = createChromeHarness(
    options.initialStorage ?? {},
    options.manifestVersion,
  )
  await import('@/entrypoints/background')
  await flushMicrotasks()

  // 初期化IIFE由来の呼び出しは以降の検証から除外する
  if (options.clearAfterImport !== false) {
    vi.clearAllMocks()
  }
  return harness
}
const triggerInstalled = async (
  harness: ChromeHarness,
  reason: 'install' | 'update' | 'chrome_update',
): Promise<void> => {
  await Promise.all(
    harness.onInstalledListeners.map(async (listener) =>
      listener({
        reason,
      }),
    ),
  )
}
const triggerStartup = async (harness: ChromeHarness): Promise<void> => {
  await Promise.all(
    harness.onStartupListeners.map(async (listener) => listener()),
  )
}

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
describe('バックグラウンドのライフサイクル時の自動オープン挙動', () => {
  it('DB準備中も期限Alarm listenerを同期登録し、scheduleはready後に開始する', async () => {
    const pending = Promise.withResolvers<undefined>()
    await loadBackground({
      clearAfterImport: false,
      setupMocks: () => mocked.ready.mockReturnValue(pending.promise),
    })
    expect(mocked.registerExpiredTabsAlarmListener).toHaveBeenCalledOnce()
    expect(
      mocked.registerExpiredTabsAlarmListener.mock.invocationCallOrder[0],
    ).toBeLessThan(mocked.ready.mock.invocationCallOrder[0] ?? 0)
    expect(mocked.setupExpiredTabsCheckAlarm).not.toHaveBeenCalled()
    expect(mocked.setupExpiredUrlRecoveryPurgeAlarm).not.toHaveBeenCalled()
    pending.resolve(undefined)
    await flushMicrotasks()
    expect(mocked.setupExpiredTabsCheckAlarm).toHaveBeenCalledOnce()
    expect(mocked.setupExpiredUrlRecoveryPurgeAlarm).toHaveBeenCalledOnce()
    expect(mocked.registerExpiredTabsAlarmListener).toHaveBeenCalledOnce()
  })

  it('reminder listenersを同期登録し、退避の消去を待たずにscheduleを照合する', async () => {
    const pending = Promise.withResolvers<undefined>()
    const purge = Promise.withResolvers<undefined>()
    await loadBackground({
      clearAfterImport: false,
      setupMocks: () => {
        mocked.ready.mockReturnValue(pending.promise)
        mocked.setupExpiredUrlRecoveryPurgeAlarm.mockReturnValue(purge.promise)
      },
    })
    expect(mocked.registerReviewReminderListeners).toHaveBeenCalledOnce()
    expect(mocked.registerAutoRemoveOpenTabs).toHaveBeenCalledOnce()
    expect(mocked.registerSavedTabTitleIndicator).toHaveBeenCalledOnce()
    expect(mocked.registerLinkCaptureLifecycle).toHaveBeenCalledOnce()
    expect(mocked.reconcileReviewReminderAlarm).not.toHaveBeenCalled()
    pending.resolve(undefined)
    await flushMicrotasks()
    expect(mocked.setupExpiredUrlRecoveryPurgeAlarm).toHaveBeenCalledOnce()
    expect(mocked.reconcileReviewReminderAlarm).toHaveBeenCalledOnce()
    purge.resolve(undefined)
    expect(
      mocked.registerReviewReminderListeners.mock.invocationCallOrder[0],
    ).toBeLessThan(mocked.ready.mock.invocationCallOrder[0] ?? 0)
  })

  it('IndexedDB readiness を旧storageやmigration stateなしで待ってからalarmを設定する', async () => {
    const harness = await loadBackground({ clearAfterImport: false })

    expect(mocked.ready).toHaveBeenCalledOnce()
    expect(mocked.setupExpiredTabsCheckAlarm).toHaveBeenCalledOnce()
    expect(
      mocked.setupExpiredTabsCheckAlarm.mock.invocationCallOrder[0],
    ).toBeGreaterThan(mocked.ready.mock.invocationCallOrder[0] ?? 0)
    expect(harness.storageGet).not.toHaveBeenCalled()
    expect(harness.storageSet).not.toHaveBeenCalled()
  })

  it('Firefox MV2のbrowserActionを登録してメッセージ初期化を完了する', async () => {
    const harness = await loadBackground({
      clearAfterImport: false,
      manifestVersion: 2,
    })
    expect(harness.actionAddListener).toHaveBeenCalledWith(
      mocked.handleExtensionActionClick,
    )
    expect(mocked.setupMessageListener).toHaveBeenCalledOnce()
    expect(harness.tabsOnCreatedAddListener).not.toHaveBeenCalled()
  })

  it('インストール時は既定値を保存し初回案内を前面で開く', async () => {
    const harness = await loadBackground({
      clearAfterImport: false,
    })
    expect(harness.onInstalledListeners).toHaveLength(1)
    expect(harness.onStartupListeners).toHaveLength(1)
    expect(harness.actionAddListener).toHaveBeenCalledWith(
      mocked.handleExtensionActionClick,
    )
    expect(harness.tabsOnCreatedAddListener).not.toHaveBeenCalled()
    expect(mocked.setupMessageListener).toHaveBeenCalledTimes(1)
    expect(mocked.ready).toHaveBeenCalledOnce()
    await triggerInstalled(harness, 'install')
    expect(mocked.openSavedTabsPage).toHaveBeenCalledTimes(1)
    expect(mocked.openSavedTabsPage).toHaveBeenCalledWith({
      automatic: { active: true, pinned: false },
    })
    expect(harness.tabsCreate).not.toHaveBeenCalled()
    expect(harness.storageSet).toHaveBeenCalledWith({
      userSettings: expect.objectContaining({
        startupPageMode: 'off',
        pinStartupPage: false,
      }),
      userSettingsInstallPending: false,
    })
    expect(harness.storageSet).toHaveBeenCalledWith({
      seenVersion: '9.9.9',
      changelogShown: true,
    })
  })

  it('更新時は変更履歴だけを非アクティブで開く', async () => {
    const harness = await loadBackground({
      initialStorage: {
        seenVersion: '9.9.8',
        changelogShown: false,
        userSettings: { startupPageMode: 'foreground', pinStartupPage: true },
      },
    })
    await triggerInstalled(harness, 'update')
    expect(harness.tabsCreate).toHaveBeenCalledWith({
      url: 'chrome-extension://tabbin/changelog.html',
      active: false,
    })
    expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
    expect(harness.storageSet).toHaveBeenCalledWith({
      seenVersion: '9.9.9',
      changelogShown: true,
    })
    expect(mocked.repairSavedTabsOrderAfterUpdate).toHaveBeenCalledOnce()
  })

  it.each([
    ['background', false, true],
    ['foreground', true, false],
  ] as const)(
    '起動時の %s モードとピン設定を個別に適用する',
    async (mode, active, pinned) => {
      const harness = await loadBackground({
        manifestVersion: active ? 3 : 2,
        initialStorage: {
          userSettings: { startupPageMode: mode, pinStartupPage: pinned },
        },
      })
      await triggerStartup(harness)
      expect(mocked.openSavedTabsPage).toHaveBeenCalledExactlyOnceWith({
        automatic: { active, pinned },
      })
      expect(harness.storageSet).not.toHaveBeenCalled()
    },
  )

  it('初回インストール後の起動時はページを開かない', async () => {
    const harness = await loadBackground()
    await triggerInstalled(harness, 'install')
    mocked.openSavedTabsPage.mockClear()
    await triggerStartup(harness)
    expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
  })

  it('初回読み取りが失敗しても、再起動後の回復時に自動表示をオフのまま初期化する', async () => {
    const install = await loadBackground()
    install.storageGet.mockRejectedValueOnce(
      new Error('temporarily unavailable'),
    )
    await triggerInstalled(install, 'install')
    expect(mocked.openSavedTabsPage).toHaveBeenCalledOnce()
    expect(mocked.logger.error).toHaveBeenCalledWith(
      'background_initial_settings_failed',
      expect.any(Error),
    )
    const persisted = await install.storageGet()
    expect(persisted).not.toHaveProperty('userSettings')

    const restarted = await loadBackground({ initialStorage: persisted })
    restarted.storageGet.mockRejectedValueOnce(new Error('still unavailable'))
    await triggerStartup(restarted)
    expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
    expect(await restarted.storageGet()).not.toHaveProperty('userSettings')

    restarted.storageSet.mockRejectedValueOnce(new Error('write unavailable'))
    await triggerStartup(restarted)
    expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
    expect(await restarted.storageGet()).not.toHaveProperty('userSettings')

    await triggerStartup(restarted)
    expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
    expect(await restarted.storageGet()).toMatchObject({
      userSettings: { startupPageMode: 'off', pinStartupPage: false },
    })
    restarted.storageSet.mockClear()
    await triggerStartup(restarted)
    expect(restarted.storageSet).not.toHaveBeenCalled()
  })

  it('初回の保留情報を保存できない場合も、後続のインストール状態の保存で再試行を予約する', async () => {
    const install = await loadBackground()
    install.storageSet.mockRejectedValueOnce(new Error('write unavailable'))
    await triggerInstalled(install, 'install')
    expect(mocked.openSavedTabsPage).toHaveBeenCalledOnce()

    const restarted = await loadBackground({
      initialStorage: await install.storageGet(),
    })
    await triggerStartup(restarted)
    expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
    expect(await restarted.storageGet()).toMatchObject({
      userSettings: { startupPageMode: 'off', pinStartupPage: false },
    })
  })

  it.each([
    { startupPageMode: 'background', pinStartupPage: false },
    { startupPageMode: 'invalid-mode' },
  ])(
    '初回初期化の再試行で、回復後に見つかった保存値を保持する: %j',
    async (userSettings) => {
      const install = await loadBackground()
      install.storageGet.mockRejectedValueOnce(
        new Error('temporarily unavailable'),
      )
      await triggerInstalled(install, 'install')
      const restarted = await loadBackground({
        initialStorage: { ...(await install.storageGet()), userSettings },
      })

      await triggerStartup(restarted)
      expect(await restarted.storageGet()).toMatchObject({ userSettings })
      expect(restarted.storageSet).toHaveBeenCalledOnce()
      expect(restarted.storageSet.mock.calls[0]?.[0]).not.toHaveProperty(
        'userSettings',
      )
    },
  )

  it.each([{}, { userSettings: { language: 'ja' } }])(
    '起動時に旧設定の前面表示とピンを引き継ぐ: %j',
    async (initialStorage) => {
      const harness = await loadBackground({ initialStorage })
      await triggerStartup(harness)
      expect(mocked.openSavedTabsPage).toHaveBeenCalledExactlyOnceWith({
        automatic: { active: true, pinned: true },
      })
    },
  )

  it.each(['off', 'invalid-mode'])(
    '起動時に %s の保存値で自動表示しない',
    async (mode) => {
      const harness = await loadBackground({
        initialStorage: {
          userSettings: { startupPageMode: mode, pinStartupPage: true },
        },
      })
      await triggerStartup(harness)
      expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
      expect(harness.storageSet).not.toHaveBeenCalled()
    },
  )

  it('changelog が既に表示済みのときだけ seenVersion を更新する', async () => {
    const harness = await loadBackground({
      initialStorage: {
        seenVersion: '9.9.8',
        changelogShown: true,
      },
    })
    await triggerInstalled(harness, 'update')
    expect(harness.tabsCreate).not.toHaveBeenCalled()
    expect(harness.storageSet).toHaveBeenCalledWith({
      seenVersion: '9.9.9',
    })
    expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
  })

  it('バージョンが同じ更新ではタブも設定も変更しない', async () => {
    const harness = await loadBackground({
      initialStorage: {
        seenVersion: '9.9.9',
        changelogShown: false,
      },
    })
    await triggerInstalled(harness, 'update')
    expect(harness.tabsCreate).not.toHaveBeenCalled()
    expect(harness.storageSet).not.toHaveBeenCalled()
    expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
  })

  it('chrome_update の onInstalled リスナーでは何もしない', async () => {
    const harness = await loadBackground()
    await triggerInstalled(harness, 'chrome_update')

    // chrome_update ではUI起動は行わない
    expect(mocked.openSavedTabsPage).not.toHaveBeenCalled()
    expect(harness.tabsCreate).not.toHaveBeenCalled()
  })

  it('インストール時の自動オープンフローのエラーを捕捉する', async () => {
    const harness = await loadBackground()
    mocked.openSavedTabsPage.mockRejectedValueOnce(new Error('open failed'))
    await triggerInstalled(harness, 'install')
    expect(mocked.logger.error).toHaveBeenCalledWith(
      'background_install_update_failed',
      expect.any(Error),
    )
    expect(harness.storageSet).not.toHaveBeenCalledWith({
      seenVersion: '9.9.9',
      changelogShown: true,
    })
  })

  it('起動時の自動オープンフローのエラーを捕捉する', async () => {
    const harness = await loadBackground()
    mocked.openSavedTabsPage.mockRejectedValueOnce(new Error('startup failed'))
    await triggerStartup(harness)
    expect(mocked.logger.error).toHaveBeenCalledWith(
      'background_saved_tabs_open_failed',
      expect.any(Error),
    )
  })

  it('IndexedDB readiness failureを捕捉してalarm処理を開始しない', async () => {
    await loadBackground({
      clearAfterImport: false,
      setupMocks: () => {
        mocked.ready.mockRejectedValueOnce(new Error('database unavailable'))
      },
    })
    expect(mocked.logger.error).toHaveBeenCalledWith(
      'background_initialization_failed',
      expect.any(Error),
    )
    expect(mocked.setupExpiredTabsCheckAlarm).not.toHaveBeenCalled()
    expect(mocked.registerExpiredTabsAlarmListener).toHaveBeenCalledOnce()
  })

  it('DB とメニュー構築が pending でも click/settings を同期登録する', async () => {
    const pending = Promise.withResolvers<undefined>()
    await loadBackground({
      clearAfterImport: false,
      setupMocks: () => {
        mocked.ready.mockReturnValue(pending.promise)
        mocked.reconcileContextMenus.mockReturnValue(pending.promise)
      },
    })
    expect(mocked.registerContextMenuClickListener).toHaveBeenCalledOnce()
    expect(mocked.registerContextMenuSettingsListener).toHaveBeenCalledOnce()
    expect(
      mocked.registerContextMenuClickListener.mock.invocationCallOrder[0],
    ).toBeLessThan(mocked.ready.mock.invocationCallOrder[0] ?? 0)
    expect(
      mocked.registerContextMenuClickListener.mock.invocationCallOrder[0],
    ).toBeLessThan(
      mocked.reconcileContextMenus.mock.invocationCallOrder[0] ?? 0,
    )
    pending.resolve(undefined)
    await flushMicrotasks()
  })

  it.each(['install', 'update'] as const)(
    '%s のみ旧メニュー定義を reset する',
    async (reason) => {
      const harness = await loadBackground({ clearAfterImport: false })
      expect(mocked.reconcileContextMenus).toHaveBeenCalledExactlyOnceWith()
      await triggerInstalled(harness, reason)
      expect(mocked.reconcileContextMenus).toHaveBeenLastCalledWith({
        reset: true,
      })
      expect(mocked.reconcileContextMenus).toHaveBeenCalledTimes(2)
    },
  )

  it('バックグラウンド初期化 IIFE のエラーを処理する', async () => {
    await loadBackground({
      clearAfterImport: false,
      setupMocks: () => {
        mocked.setupExpiredTabsCheckAlarm.mockImplementation(() => {
          throw new Error('alarm failed')
        })
      },
    })
    expect(mocked.logger.error).toHaveBeenCalledWith(
      'background_initialization_failed',
      expect.any(Error),
    )
    expect(mocked.setupExpiredTabsCheckAlarm).toHaveBeenCalledOnce()
  })

  it('本番モードでも console globals を上書きしない', async () => {
    const originalLog = console.log
    const originalDebug = console.debug
    try {
      await loadBackground({
        clearAfterImport: false,
        dev: false,
      })
      expect(console.log).toBe(originalLog)
      expect(console.debug).toBe(originalDebug)
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
