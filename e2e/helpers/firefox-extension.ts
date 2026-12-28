import path from 'node:path'

/* eslint-disable playwright/no-skipped-test -- Firefox startup smoke is gated by FIREFOX_EXTENSION_SMOKE=1 */
import {
  navigateAfterFirefoxInstall,
  withFirefoxExtension,
} from '#firefox-extension-session'
import type { FirefoxExtensionSession } from '#firefox-extension-session'
import { expect, test as base } from '@playwright/test'

const firefoxArtifactDir = path.join(process.cwd(), '.output', 'firefox-mv2')
const FIREFOX_SMOKE_EXTENSION_ID = 'tabbin@local'

const SMOKE_FLAG = 'FIREFOX_EXTENSION_SMOKE'
const SMOKE_SKIP_REASON =
  'set FIREFOX_EXTENSION_SMOKE=1 to run the Firefox startup smoke'

export const isFirefoxExtensionSmokeEnabled = (): boolean =>
  process.env[SMOKE_FLAG] === '1'

// Synchronously walk the parsed addon entries once from memory instead of
// nesting null/type checks each iteration.
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const getString = (
  record: Record<string, unknown>,
  key: string,
): string | undefined => {
  const value = record[key]
  return typeof value === 'string' ? value : undefined
}

export const findInstallUuid = (parsed: unknown): string | undefined => {
  if (!isRecord(parsed)) {
    return undefined
  }
  const addonsValue: unknown = parsed.addons
  const addons = Array.isArray(addonsValue) ? addonsValue : []
  for (const entry of addons) {
    if (!isRecord(entry)) {
      continue
    }
    if (getString(entry, 'id') !== FIREFOX_SMOKE_EXTENSION_ID) {
      continue
    }
    // `moz-extension://` origin uses Firefox's installation-specific
    // `internalUUID`, NOT the add-on manifest `id`. Falling back to `id`
    // would produce `moz-extension://tabbin@local/` which Firefox rejects
    // as an invalid origin. We refuse to return a UUID unless
    // `internalUUID` is actually present in extensions.json.
    const internalUuid = getString(entry, 'internalUUID')
    if (internalUuid !== undefined) {
      return internalUuid
    }
  }
  return undefined
}

const ensureSmokeEnabled = (): void => {
  if (!isFirefoxExtensionSmokeEnabled()) {
    base.skip(true, SMOKE_SKIP_REASON)
  }
}

type FirefoxExtensionSmokeFixtures = {
  firefoxNativeSession: FirefoxExtensionSession
  firefoxAppProbe: { install?: () => void }
}

export const test = base.extend<FirefoxExtensionSmokeFixtures>({
  firefoxAppProbe: [{}, { option: true }],
  firefoxNativeSession: async ({ firefoxAppProbe }, runFixture) => {
    ensureSmokeEnabled()
    await withFirefoxExtension(
      firefoxArtifactDir,
      async (session) => {
        await navigateAfterFirefoxInstall(session, 'options.html')
        const runtime: unknown = await session.evaluate(
          'return { id: browser.runtime.id, origin: browser.runtime.getURL("/") }',
        )
        expect(runtime).toEqual({
          id: FIREFOX_SMOKE_EXTENSION_ID,
          origin: `${session.origin}/`,
        })
        await runFixture(session)
      },
      firefoxAppProbe.install,
    )
  },
})

export { expect }
