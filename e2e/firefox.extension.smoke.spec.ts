/* eslint-disable playwright/no-skipped-test -- Firefox startup smoke is gated by FIREFOX_EXTENSION_SMOKE=1 */
import {
  expect,
  isFirefoxExtensionSmokeEnabled,
  test,
} from './helpers/firefox-extension'

test.describe('Firefox extension startup smoke', () => {
  test.beforeAll(() => {
    test.skip(
      !isFirefoxExtensionSmokeEnabled(),
      'set FIREFOX_EXTENSION_SMOKE=1 to run the Firefox startup smoke',
    )
  })

  test('Firefox temporarily installs the artifact and exposes its runtime UUID', async ({
    firefoxNativeSession,
  }) => {
    const { evaluate, origin } = firefoxNativeSession
    expect(origin).toMatch(/^moz-extension:\/\/[a-f0-9-]{36}$/u)
    expect(
      await evaluate(
        'return fetch(browser.runtime.getURL("options.html")).then(response => response.ok)',
      ),
    ).toBe(true)
    await expect
      .poll(async () => evaluate('return location.href'))
      .toBe(`${origin}/app.html#/options`)
  })
})
