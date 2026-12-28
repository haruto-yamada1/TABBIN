/* eslint-disable playwright/no-skipped-test -- Firefox extension UI smoke is gated by FIREFOX_EXTENSION_SMOKE=1 */
import {
  expect,
  isFirefoxExtensionSmokeEnabled,
  test,
} from './helpers/firefox-extension'

test.describe('Firefox extension UI smoke', () => {
  test.beforeAll(() => {
    test.skip(
      !isFirefoxExtensionSmokeEnabled(),
      'set FIREFOX_EXTENSION_SMOKE=1 to run the Firefox UI smoke',
    )
  })

  test('TABBIN options page renders in Firefox', async ({
    firefoxNativeSession,
  }) => {
    const { evaluate } = firefoxNativeSession
    await expect
      .poll(async () => evaluate('return document.title'), { timeout: 10_000 })
      .toMatch(/\S/u)
  })

  test('TABBIN saved-tabs page renders in Firefox', async ({
    firefoxNativeSession,
  }) => {
    const { evaluate, navigate } = firefoxNativeSession
    await navigate('app.html#/saved-tabs')
    await expect
      .poll(async () => evaluate('return location.hash'))
      .toMatch(/^#\/saved-tabs/u)
    await expect
      .poll(async () => evaluate('return document.title'), { timeout: 10_000 })
      .toMatch(/\S/u)
  })

  test('extension storage read/write contract survives under Firefox', async ({
    firefoxNativeSession,
  }) => {
    const result = await firefoxNativeSession.evaluate(`
      return (async () => {
        // Firefox's chrome.* compatibility namespace uses callbacks. Check
        // the same storage through both that namespace and browser.* promises.
        const key = 'tabbin-smoke-read-write'
        const call = (invoke) => new Promise((resolve, reject) => {
          invoke((value) => {
            const error = chrome.runtime.lastError
            if (error) reject(new Error(error.message))
            else resolve(value)
          })
        })
        const store = chrome.storage.local
        await call(done => store.clear(done))
        await call(done => store.set({ [key]: 'written' }, done))
        const stored = await browser.storage.local.get(key)
        const read = await call(done => store.get(key, done))
        await call(done => store.clear(done))
        return [stored[key], read[key], await browser.storage.local.get(key)]
      })()
    `)
    expect(result).toEqual(['written', 'written', {}])
  })
})
