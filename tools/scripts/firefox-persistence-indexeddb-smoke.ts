import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import os from 'node:os'
import path from 'node:path'

// eslint-disable-next-line import/no-relative-parent-imports -- native capture smoke shares its WebDriver result contract
import type { FirefoxCaptureSafetySmokeResult } from '../../e2e/support/firefox-capture-safety-harness'
// eslint-disable-next-line import/no-relative-parent-imports -- native alarm smoke shares its WebDriver result contract
import type { FirefoxExpiredTabsAlarmSmokeResult } from '../../e2e/support/firefox-expired-tabs-alarm-harness'
// eslint-disable-next-line import/no-relative-parent-imports -- native browser smoke result is a shared WebDriver boundary contract
import type { FirefoxSavedTabsPageSmokeResult } from '../../e2e/support/firefox-saved-tabs-page-harness'
// eslint-disable-next-line import/no-relative-parent-imports -- native settings smoke shares its WebDriver result contract
import type { FirefoxSettingsSafetySmokeResult } from '../../e2e/support/firefox-settings-safety-harness'
// eslint-disable-next-line import/no-relative-parent-imports -- native drag smoke shares its WebDriver result contract
import type * as FirefoxDragSmoke from '../../e2e/support/firefox-url-drag-identity-harness'
// eslint-disable-next-line import/no-relative-parent-imports -- shared browser harness result is the WebDriver protocol contract
import type { FirefoxUrlOpeningSmokeResult } from '../../e2e/support/firefox-url-opening-harness'
// eslint-disable-next-line import/no-relative-parent-imports -- opt-in native measurement shares its browser result contract
import type { StagedOpeningMeasurement } from '../../e2e/support/staged-url-opening-measurements'
import { recordAcademyNativeProof } from './firefoxAcademyNativeProof'
import { runFirefoxAcademyUiSmoke } from './firefoxAcademyUiSmoke'
import {
  createFirefoxSmokeProcessEnvironment,
  FirefoxIndexedDbSmokeUnsupportedError,
  resolveFirefoxSmokeEnvironment,
} from './firefoxSmokeEnvironment'
import { parseStagedOpeningMeasurements } from './stagedOpeningMeasurementContract'

const EXTENSION_ID = 'tabbin@local'
const SMOKE_PAGE = 'firefox-persistence-indexeddb-smoke.html'
const DRIVER_START_TIMEOUT_MS = 15_000
const EXTENSION_UUID_TIMEOUT_MS = 10_000
const WEBDRIVER_SCRIPT_TIMEOUT_MS = 60_000

const repoRoot = path.resolve(import.meta.dirname, '../..')
const firefoxArtifactDir = path.join(repoRoot, '.output', 'firefox-mv2')
const harnessBundlePath = path.join(
  repoRoot,
  '.output',
  'firefox-persistence-indexeddb-harness.js',
)

type JsonRecord = Record<string, unknown>

type WebDriverSession = {
  readonly baseUrl: string
  readonly id: string
  readonly profileDir: string
  readonly version: string
}

type SmokeResult = {
  readonly academy: {
    readonly first: {
      readonly lessonId: string
      readonly generation: string | null
      readonly startedAt: number | null
      readonly skippedAt: number | null
      readonly mastered: boolean
    }
  }
  readonly savedTabsPage?: FirefoxSavedTabsPageSmokeResult
  readonly settingsSafety?: FirefoxSettingsSafetySmokeResult
  readonly captureSafety?: FirefoxCaptureSafetySmokeResult
  readonly expiredTabsAlarm?: FirefoxExpiredTabsAlarmSmokeResult
  readonly urlDragIdentity?: FirefoxDragSmoke.FirefoxUrlDragIdentitySmokeResult
  readonly urlOpening?: FirefoxUrlOpeningSmokeResult
  readonly urlOpeningAfterRestart?: readonly string[]
  readonly privateAccessAllowed?: boolean
  readonly inIncognitoContext?: boolean
  readonly incognitoPolicy?: string
  readonly backup: {
    readonly data: {
      readonly analyticsViews: readonly unknown[]
      readonly conversations: readonly unknown[]
      readonly messages: readonly unknown[]
      readonly savedTabs: {
        readonly memberships: readonly { readonly notes?: string }[]
        readonly urls: readonly { readonly url: string }[]
      }
    }
    readonly schemaVersion: number
  }
  readonly emptyProjection?: {
    readonly collections: number
    readonly memberships: number
    readonly urls: number
  }
  readonly failedOperationCalls?: number
  readonly indexedDbFailureName?: string
  readonly obsoleteStorageAfterWrite?: JsonRecord
  readonly obsoleteStorageBefore?: JsonRecord
  readonly recoveryAfterFailure?: string
  readonly recoveryAfterRetry?: string
  readonly projection: {
    readonly collections: number
    readonly memberships: number
    readonly urls: number
  }
  readonly savedTabsReadCount?: number
  readonly storageIndependent: boolean
}

class WebDriverCommandError extends Error {
  constructor(command: string, value: unknown) {
    super(`WebDriver command ${command} failed: ${JSON.stringify(value)}`)
    this.name = 'WebDriverCommandError'
  }
}

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const delay = async (milliseconds: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds)
  })

const listenOnLoopback = async (server: Server): Promise<number> => {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return address.port
}

const reservePort = async (): Promise<number> => {
  await using server = createServer()
  return await listenOnLoopback(server)
}

const webdriverRequest = async <Value>(
  baseUrl: string,
  command: string,
  init?: RequestInit,
): Promise<Value> => {
  const response = await fetch(`${baseUrl}${command}`, init)
  const payload: unknown = await response.json()
  if (!isRecord(payload) || !Object.hasOwn(payload, 'value')) {
    throw new WebDriverCommandError(command, payload)
  }
  const value = payload.value
  if (!response.ok || (isRecord(value) && typeof value.error === 'string')) {
    throw new WebDriverCommandError(command, value)
  }
  // eslint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- WebDriver protocol response type is validated by each command boundary
  return value as Value
}

const createSmokeAddon = async (
  temporaryRoot: string,
  preserveBackground = false,
): Promise<string> => {
  if (!existsSync(firefoxArtifactDir) || !existsSync(harnessBundlePath)) {
    throw new Error(
      'Firefox artifact and IndexedDB harness must be built before the smoke.',
    )
  }

  const addonDir = path.join(temporaryRoot, 'addon')
  const xpiPath = path.join(temporaryRoot, 'tabbin-firefox-indexeddb.xpi')
  await cp(firefoxArtifactDir, addonDir, { recursive: true })
  await cp(
    harnessBundlePath,
    path.join(addonDir, 'firefox-persistence-indexeddb-harness.js'),
  )
  if (process.env.MEASURE_STAGED_URL_OPENING === '1') {
    await cp(
      path.join(repoRoot, '.output/staged-url-opening-measurements.js'),
      path.join(addonDir, 'staged-url-opening-measurements.js'),
    )
  }

  const manifestPath = path.join(addonDir, 'manifest.json')
  const parsedManifest: unknown = JSON.parse(
    await readFile(manifestPath, 'utf8'),
  )
  if (!isRecord(parsedManifest)) {
    throw new Error('Firefox artifact manifest must be an object.')
  }
  const manifest = parsedManifest
  // The harness opens the fresh database and owns each restart assertion.
  if (!preserveBackground) {
    delete manifest.background
  }
  const browserSpecificSettings = isRecord(manifest.browser_specific_settings)
    ? manifest.browser_specific_settings
    : {}
  const gecko = isRecord(browserSpecificSettings.gecko)
    ? browserSpecificSettings.gecko
    : {}
  manifest.browser_specific_settings = {
    ...browserSpecificSettings,
    gecko: { ...gecko, id: EXTENSION_ID },
  }
  await writeFile(manifestPath, `${JSON.stringify(manifest)}\n`, 'utf8')
  await writeFile(
    path.join(addonDir, SMOKE_PAGE),
    '<!doctype html><meta charset="utf-8"><title>Firefox IndexedDB persistence smoke</title>',
    'utf8',
  )

  const zip = spawnSync('zip', ['-qr', xpiPath, '.'], {
    cwd: addonDir,
    encoding: 'utf8',
  })
  if (zip.error || zip.status !== 0) {
    throw new FirefoxIndexedDbSmokeUnsupportedError(
      `could not create the temporary XPI: ${zip.error?.message ?? zip.stderr}`,
    )
  }
  return xpiPath
}

const waitForDriver = async (
  baseUrl: string,
  getDriverFailure: () => Error | undefined,
): Promise<void> => {
  const deadline = Date.now() + DRIVER_START_TIMEOUT_MS
  while (Date.now() < deadline) {
    const failure = getDriverFailure()
    if (failure) {
      throw new FirefoxIndexedDbSmokeUnsupportedError(
        'geckodriver exited before accepting requests.',
        { cause: failure },
      )
    }
    try {
      // eslint-disable-next-line no-await-in-loop -- readiness polling must be sequential
      await webdriverRequest<unknown>(baseUrl, '/status')
      return
    } catch {
      // eslint-disable-next-line no-await-in-loop -- readiness polling must be sequential
      await delay(100)
    }
  }
  throw new FirefoxIndexedDbSmokeUnsupportedError(
    'geckodriver did not become ready before timeout.',
  )
}

const createSession = async (
  baseUrl: string,
  profileDir: string,
  binary: string,
): Promise<WebDriverSession> => {
  const headless = process.env.FIREFOX_INDEXEDDB_HEADLESS !== '0'
  const firefoxOptions: JsonRecord = {
    args: [...(headless ? ['-headless'] : []), '-profile', profileDir],
    prefs: {
      'app.update.enabled': false,
      'datareporting.healthreport.uploadEnabled': false,
      'datareporting.policy.dataSubmissionEnabled': false,
      'extensions.autoDisableScopes': 0,
      'extensions.enabledScopes': 15,
      'extensions.startupScanScopes': 15,
      'extensions.update.enabled': false,
      'xpinstall.signatures.required': false,
      'ui.prefersReducedMotion': 1,
    },
    binary,
  }
  let created: unknown
  try {
    created = await webdriverRequest<unknown>(baseUrl, '/session', {
      body: JSON.stringify({
        capabilities: {
          alwaysMatch: {
            browserName: 'firefox',
            'moz:firefoxOptions': firefoxOptions,
          },
        },
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    })
  } catch (error) {
    throw new FirefoxIndexedDbSmokeUnsupportedError(
      'Firefox could not be launched by geckodriver.',
      { cause: error },
    )
  }
  if (!isRecord(created) || typeof created.sessionId !== 'string') {
    throw new WebDriverCommandError('/session', created)
  }
  const capabilities = isRecord(created.capabilities)
    ? created.capabilities
    : {}
  const actualProfile = capabilities['moz:profile']
  if (actualProfile !== profileDir) {
    throw new Error(
      `Firefox did not use the restart profile (${String(actualProfile)}).`,
    )
  }
  return {
    baseUrl,
    id: created.sessionId,
    profileDir,
    version:
      typeof capabilities.browserVersion === 'string'
        ? capabilities.browserVersion
        : 'unknown',
  }
}

const sessionCommand = async <Value>(
  session: WebDriverSession,
  command: string,
  body?: unknown,
): Promise<Value> =>
  webdriverRequest<Value>(
    session.baseUrl,
    `/session/${session.id}${command}`,
    body === undefined
      ? undefined
      : {
          body: JSON.stringify(body),
          headers: { 'content-type': 'application/json' },
          method: 'POST',
        },
  )

const deleteSession = async (session: WebDriverSession): Promise<void> => {
  await webdriverRequest<unknown>(session.baseUrl, `/session/${session.id}`, {
    method: 'DELETE',
  })
}

const installAddon = async (
  session: WebDriverSession,
  xpiPath: string,
): Promise<void> => {
  const addonId = await sessionCommand<string>(session, '/moz/addon/install', {
    path: xpiPath,
    temporary: true,
  })
  assert.equal(addonId, EXTENSION_ID)
}

const decodeFirefoxUuidPreference = (source: string): string | undefined => {
  const match =
    /user_pref\("extensions\.webextensions\.uuids",\s*("(?:\\.|[^"\\])*")\);/u.exec(
      source,
    )
  if (!match?.[1]) {
    return undefined
  }
  const serializedMap: unknown = JSON.parse(match[1])
  if (typeof serializedMap !== 'string') {
    return undefined
  }
  const uuidMap: unknown = JSON.parse(serializedMap)
  if (!isRecord(uuidMap)) {
    return undefined
  }
  const uuid = uuidMap[EXTENSION_ID]
  return typeof uuid === 'string' ? uuid : undefined
}

const resolveExtensionUuid = async (profileDir: string): Promise<string> => {
  const prefsPath = path.join(profileDir, 'prefs.js')
  const deadline = Date.now() + EXTENSION_UUID_TIMEOUT_MS
  while (Date.now() < deadline) {
    try {
      const uuid = decodeFirefoxUuidPreference(
        // eslint-disable-next-line no-await-in-loop -- Firefox preference polling must be sequential
        await readFile(prefsPath, 'utf8'),
      )
      if (uuid) {
        return uuid
      }
    } catch {
      // Firefox writes prefs.js asynchronously after the temporary install.
    }
    // eslint-disable-next-line no-await-in-loop -- Firefox preference polling must be sequential
    await delay(100)
  }
  throw new Error('Firefox did not persist the extension internal UUID.')
}

const runHarnessPhase = async <Result = SmokeResult>(
  session: WebDriverSession,
  phase: 'fresh' | 'verify' | 'alarm' | 'drag-background',
  captureOrigin?: string,
): Promise<Result> => {
  const uuid = await resolveExtensionUuid(session.profileDir)
  await sessionCommand(session, '/url', {
    url: `moz-extension://${uuid}/${phase === 'drag-background' ? 'app.html#/options' : SMOKE_PAGE}`,
  })
  await sessionCommand(session, '/timeouts', {
    script: WEBDRIVER_SCRIPT_TIMEOUT_MS,
  })
  const execution = await sessionCommand<unknown>(session, '/execute/async', {
    args: [phase, captureOrigin ?? null],
    script: `
      const phase = arguments[0]
      const captureOrigin = arguments[1]
      const done = arguments[arguments.length - 1]
      const run = () => {
        const api = globalThis.__tabbinFirefoxPersistenceSmoke
        if (!api) {
          done({ ok: false, error: { name: 'HarnessMissingError', message: 'IndexedDB harness global is missing.' } })
          return
        }
        api.runFirefoxPersistenceSmoke(phase, captureOrigin).then(
          (value) => done({ ok: true, value }),
          (error) => done({ ok: false, error: { name: error?.name, message: error?.message, stack: error?.stack } }),
        )
      }
      const element = document.createElement('script')
      element.type = 'module'
      element.src = chrome.runtime.getURL('firefox-persistence-indexeddb-harness.js')
      element.onload = run
      element.onerror = () => done({ ok: false, error: { name: 'HarnessLoadError', message: element.src } })
      document.documentElement.append(element)
    `,
  })
  if (!isRecord(execution) || execution.ok !== true) {
    throw new WebDriverCommandError(`IndexedDB harness ${phase}`, execution)
  }
  // eslint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- harness result is asserted field-by-field immediately after this protocol boundary
  return execution.value as Result
}

const assertExpiredTabsAlarmResult = (result: {
  readonly expiredTabsAlarm?: FirefoxExpiredTabsAlarmSmokeResult
}): void => {
  assert.deepEqual(result.expiredTabsAlarm, {
    alarmFired: true,
    expiredRemoved: true,
    expiredRecovered: true,
    freshPreserved: true,
    favoritePreserved: true,
    otherAlarmsUnchanged: true,
    notificationsUnchanged: true,
    settingsUnchanged: true,
    restored: true,
  })
}

const assertFreshResult = (result: SmokeResult): JsonRecord => {
  assert.deepEqual(result.urlDragIdentity, {
    savedOriginalUrls: true,
    exactIdRemoved: true,
    lookalikesPreserved: true,
    membershipsPreserved: true,
    hashMismatchPreserved: true,
    queryMismatchPreserved: true,
    externalDropDisabledPreserved: true,
    duplicateDropPreservedNewId: true,
    clearedDragPreserved: true,
    restored: true,
  })
  assert.deepEqual(result.captureSafety, {
    completedTabClosed: true,
    directFailures: 16,
    toolbarFailures: 16,
    fixtureTabs: 3,
    loadingTabPreserved: true,
    tabsUnchanged: true,
    persistenceUnchanged: true,
    settingsUnchanged: true,
    restored: true,
  })
  assert.deepEqual(result.settingsSafety, {
    missingStatus: 'missing',
    firstUseDefaults: true,
    legacyStatus: 'available',
    legacyReadUnchanged: true,
    legacyUpgradePreserved: true,
    invalidStatus: 'invalid',
    invalidReadRejected: true,
    invalidWriteRejected: true,
    invalidUnchanged: true,
    resetStatus: 'available',
    resetDefaults: true,
    restored: true,
  })
  assert.equal(result.academy.first.lessonId, 'pin-extension')
  assert.ok(result.academy.first.startedAt)
  assert.ok(result.academy.first.skippedAt)
  assert.equal(result.academy.first.mastered, false)
  assert.equal(result.incognitoPolicy, 'not_allowed')
  assert.equal(result.privateAccessAllowed, false)
  assert.equal(result.inIncognitoContext, false)
  assert.equal(result.storageIndependent, true)
  assert.deepEqual(result.emptyProjection, {
    collections: 0,
    memberships: 0,
    urls: 0,
  })
  assert.deepEqual(result.projection, {
    collections: 2,
    memberships: 2,
    urls: 2,
  })
  assert.equal(result.backup.schemaVersion, 2)
  assert.equal(result.backup.data.analyticsViews.length, 1)
  assert.equal(result.backup.data.conversations.length, 1)
  assert.equal(result.backup.data.messages.length, 1)
  assert.ok(result.obsoleteStorageBefore)
  assertUrlOpeningResult(result.urlOpening)
  assert.ok(
    result.savedTabsPage,
    'Firefox Saved Tabs lifecycle result must be present.',
  )
  assert.deepEqual(
    result.savedTabsPage.scenarios.map(({ requestedPath }) => requestedPath),
    ['saved-tabs.html', 'app.html#/saved-tabs?mode=custom'],
  )
  for (const scenario of result.savedTabsPage.scenarios) {
    assert.deepEqual(scenario.concurrentIds, [
      scenario.mainId,
      scenario.mainId,
      scenario.mainId,
    ])
    assert.equal(scenario.reusedId, scenario.mainId)
    assert.equal(scenario.mainPinned, true)
    assert.equal(scenario.duplicateRemoved, true)
    assert.equal(scenario.fakeUntouched, true)
    assert.equal(scenario.navigatedUntouched, true)
    assert.notEqual(scenario.replacementId, null)
    assert.notEqual(scenario.replacementId, scenario.mainId)
    assert.equal(scenario.replacementIsSavedTabsPage, true)
  }
  return result.obsoleteStorageBefore
}

const runOpeningMeasurements = async (
  session: WebDriverSession,
): Promise<readonly StagedOpeningMeasurement[]> => {
  await sessionCommand(session, '/timeouts', { script: 180_000 })
  const execution = await sessionCommand<unknown>(session, '/execute/async', {
    args: [],
    script: `
      const done = arguments[arguments.length - 1]
      const element = document.createElement('script')
      element.src = chrome.runtime.getURL('staged-url-opening-measurements.js')
      element.onload = () => globalThis.__tabbinStagedOpeningMeasurements.runStagedOpeningMeasurements().then(
        value => done({ ok: true, value }),
        error => done({ ok: false, error: { name: error?.name, message: error?.message } }),
      )
      element.onerror = () => done({ ok: false, error: 'Measurement harness did not load.' })
      document.documentElement.append(element)
    `,
  })
  if (
    !isRecord(execution) ||
    execution.ok !== true ||
    !Array.isArray(execution.value)
  ) {
    throw new WebDriverCommandError('Staged opening measurement', execution)
  }
  return parseStagedOpeningMeasurements(execution.value)
}

const assertUrlOpeningResult = (
  result: FirefoxUrlOpeningSmokeResult | undefined,
): void => {
  assert.ok(result, 'Firefox URL-opening regression result must be present.')
  for (const [name, scenario, ids, urls] of [
    [
      'single',
      result.single,
      ['opening-single'],
      ['https://example.com/firefox-opening-single'],
    ],
    [
      'newWindow',
      result.newWindow,
      ['opening-window-1', 'opening-window-2'],
      [
        'https://example.com/firefox-opening-window-1',
        'https://example.com/firefox-opening-window-2',
      ],
    ],
    [
      'backgroundTabs',
      result.backgroundTabs,
      ['opening-background-1', 'opening-background-2'],
      [
        'https://example.com/firefox-opening-background-1',
        'https://example.com/firefox-opening-background-2',
      ],
    ],
  ] as const) {
    assert.equal(
      scenario.errorCode,
      undefined,
      `${name} falsely reported browser creation failure.`,
    )
    assert.deepEqual(
      scenario.openedUrls,
      urls,
      `${name} must report the requested URLs.`,
    )
    assert.deepEqual(scenario.failureReasons, [])
    assert.deepEqual(
      scenario.removedIds.toSorted((left, right) => left.localeCompare(right)),
      ids.toSorted((left, right) => left.localeCompare(right)),
    )
    assert.equal(scenario.createdTabCount, ids.length)
    for (const id of ids) {
      assert.equal(scenario.remainingIds.includes(id), false)
    }
  }
  assert.equal(result.keep.errorCode, undefined)
  assert.deepEqual(result.keep.openedUrls, [
    'https://example.com/firefox-opening-keep',
  ])
  assert.equal(result.keep.createdTabCount, 1)
  assert.deepEqual(result.keep.removedIds, [])
  assert.ok(result.keep.remainingIds.includes('opening-keep'))
  assert.equal(result.retryAfterSuccess.errorCode, 'URL_RECORD_NOT_FOUND')
  assert.equal(
    result.retryAfterSuccess.createdTabCount,
    0,
    'Retrying a removed row must not create a duplicate tab.',
  )
  assert.deepEqual(result.retryAfterSuccess.openedUrls, [])
  assert.equal(result.rejected.errorCode, 'restrictedUrl')
  assert.equal(result.rejected.createdTabCount, 0)
  assert.deepEqual(result.rejected.openedUrls, [])
  assert.deepEqual(result.rejected.removedIds, [])
  assert.deepEqual(result.rejected.remainingIds, [
    'opening-keep',
    'opening-rejected',
  ])
  assert.deepEqual(result.remainingAfterReconnect, [
    'opening-keep',
    'opening-rejected',
  ])
}

const assertVerifyResult = (
  result: SmokeResult,
  obsoleteStorageBefore: JsonRecord,
  backupBefore: SmokeResult['backup'],
): void => {
  assert.equal(result.storageIndependent, true)
  assert.equal(result.failedOperationCalls, 0)
  assert.equal(result.recoveryAfterFailure, 'unavailable')
  assert.equal(result.recoveryAfterRetry, 'available')
  assert.ok(result.savedTabsReadCount && result.savedTabsReadCount > 0)
  assert.ok(result.indexedDbFailureName)
  assert.deepEqual(result.urlOpeningAfterRestart, [
    'opening-keep',
    'opening-rejected',
  ])
  assert.deepEqual(result.projection, {
    collections: 2,
    memberships: 3,
    urls: 3,
  })
  assert.deepEqual(result.obsoleteStorageAfterWrite, obsoleteStorageBefore)
  assert.equal(result.backup.schemaVersion, 2)
  assert.deepEqual(
    result.backup.data.analyticsViews,
    backupBefore.data.analyticsViews,
  )
  assert.deepEqual(
    result.backup.data.conversations,
    backupBefore.data.conversations,
  )
  assert.deepEqual(result.backup.data.messages, backupBefore.data.messages)
  assert.ok(
    result.backup.data.savedTabs.urls.some(
      ({ url }) => url === 'https://example.com/firefox-write',
    ),
  )
  assert.ok(
    result.backup.data.savedTabs.memberships.some(
      ({ notes }) => notes === 'written after Firefox restart',
    ),
  )
}

const run = async (): Promise<void> => {
  const executables = resolveFirefoxSmokeEnvironment()
  const temporaryRoot = await mkdtemp(
    path.join(os.tmpdir(), 'tabbin-firefox-persistence-indexeddb-'),
  )
  const profileDir = path.join(temporaryRoot, 'profile')
  await mkdir(profileDir)
  if (process.platform === 'darwin') {
    // Precreate disposable Cocoa home directories so macOS does not add
    // user-home deny-delete ACLs to this temporary test state.
    await Promise.all(
      ['Library/Application Support', 'Documents', 'Downloads'].map(
        async (directory) =>
          mkdir(path.join(temporaryRoot, directory), { recursive: true }),
      ),
    )
  }
  const xpiPath = await createSmokeAddon(temporaryRoot)
  const port = await reservePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const driverLogs: string[] = []
  let driverFailure: Error | undefined
  const geckodriver = spawn(
    executables.geckodriverPath,
    ['--port', String(port), '--allow-system-access', '--log', 'info'],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: createFirefoxSmokeProcessEnvironment({
        environment: process.env,
        platform: process.platform,
        appDataDirectory: temporaryRoot,
      }),
    },
  )
  for (const stream of [geckodriver.stdout, geckodriver.stderr]) {
    stream.setEncoding('utf8')
    stream.on('data', (chunk: string) => driverLogs.push(chunk))
  }
  geckodriver.once('error', (error) => {
    driverFailure = error
  })
  geckodriver.once('exit', (code, signal) => {
    if (code !== 0) {
      driverFailure = new Error(
        `geckodriver exited with ${String(code)} (${String(signal)}).`,
      )
    }
  })

  let session: WebDriverSession | undefined
  try {
    await waitForDriver(baseUrl, () => driverFailure)
    session = await createSession(baseUrl, profileDir, executables.firefoxPath)
    await installAddon(session, xpiPath)
    const captureFixture = createServer((request, response) => {
      // Hold the response until the harness removes the navigating tab.
      if (request.url !== '/capture-loading') {
        response.writeHead(200, { 'Content-Type': 'text/html' })
        response.end('<!doctype html><title>Firefox capture fixture</title>')
      }
    })
    const capturePort = await listenOnLoopback(captureFixture)
    const fresh = await runHarnessPhase(
      session,
      'fresh',
      `http://127.0.0.1:${capturePort}`,
    ).finally(() => {
      captureFixture.close()
      captureFixture.closeAllConnections()
    })
    const obsoleteStorageBefore = assertFreshResult(fresh)
    const firefoxVersion = session.version
    const openingMeasurements =
      process.env.MEASURE_STAGED_URL_OPENING === '1'
        ? await runOpeningMeasurements(session)
        : undefined

    await deleteSession(session)
    session = undefined

    session = await createSession(baseUrl, profileDir, executables.firefoxPath)
    await installAddon(session, xpiPath)
    const verified = await runHarnessPhase(session, 'verify')
    assertVerifyResult(verified, obsoleteStorageBefore, fresh.backup)
    assert.deepEqual(verified.academy, fresh.academy)
    const verifiedSession = session
    const academyUI = await runFirefoxAcademyUiSmoke(
      async (command, body) => sessionCommand(verifiedSession, command, body),
      `moz-extension://${await resolveExtensionUuid(verifiedSession.profileDir)}`,
    )

    // The persistence phases intentionally omit background to own DB bootstrap.
    // Use a separate profile and the production background for the native alarm.
    await deleteSession(session)
    session = undefined
    const alarmRoot = path.join(temporaryRoot, 'alarm')
    const alarmProfile = path.join(alarmRoot, 'profile')
    await mkdir(alarmProfile, { recursive: true })
    const alarmXpi = await createSmokeAddon(alarmRoot, true)
    session = await createSession(
      baseUrl,
      alarmProfile,
      executables.firefoxPath,
    )
    await installAddon(session, alarmXpi)
    const alarmResult = await runHarnessPhase<{
      readonly expiredTabsAlarm: FirefoxExpiredTabsAlarmSmokeResult
    }>(session, 'alarm')
    assertExpiredTabsAlarmResult(alarmResult)
    const dragBackground = await runHarnessPhase<{
      readonly urlDragBackground: FirefoxDragSmoke.FirefoxUrlDragBackgroundSmokeResult
    }>(session, 'drag-background')
    assert.deepEqual(dragBackground.urlDragBackground, {
      backgroundMessagesHandled: true,
      matchingNativeTabPreserved: true,
      hashMismatchPreserved: true,
      queryMismatchPreserved: true,
      exactIdRemoved: true,
      lookalikesPreserved: true,
      externalDropDisabledPreserved: true,
      restored: true,
    })

    const result = {
      firefoxVersion,
      academyUI,
      ...(openingMeasurements ? { openingMeasurements } : {}),
      fresh: {
        ...fresh.projection,
        storageIndependent: fresh.storageIndependent,
      },
      restart: {
        failedOperationCalls: verified.failedOperationCalls,
        indexedDbFailureName: verified.indexedDbFailureName,
        obsoleteMetadataIgnored: true,
        recoveryAfterRetry: verified.recoveryAfterRetry,
        projection: verified.projection,
        savedTabsReadCount: verified.savedTabsReadCount,
      },
      schemaVersion: verified.backup.schemaVersion,
      savedTabsPage: fresh.savedTabsPage,
      settingsSafety: fresh.settingsSafety,
      captureSafety: fresh.captureSafety,
      expiredTabsAlarm: alarmResult.expiredTabsAlarm,
      urlOpening: fresh.urlOpening,
      urlDragIdentity: fresh.urlDragIdentity,
      urlDragBackground: dragBackground.urlDragBackground,
      urlOpeningAfterRestart: verified.urlOpeningAfterRestart,
      status: 'passed',
    }
    await recordAcademyNativeProof(
      result,
      process.env.ACADEMY_NATIVE_PROOF_PATH,
    )
    console.log(JSON.stringify(result, null, 2))
  } catch (error) {
    if (driverLogs.length > 0) {
      console.error(driverLogs.join('').trim())
    }
    throw error
  } finally {
    if (session) {
      await deleteSession(session).catch(() => undefined)
    }
    geckodriver.kill('SIGTERM')
    await rm(temporaryRoot, { force: true, recursive: true })
  }
}

await run()
