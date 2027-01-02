// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'

import { listHiddenUrls, relistHiddenUrls } from './hiddenUrlRecovery'

const dataPlane = vi.hoisted(() => ({
  listHiddenUrls: vi.fn(async () => [{ id: 'url', title: '', url: 'u' }]),
  relistHiddenUrls: vi.fn(async () => 1),
}))
vi.mock('./backgroundSavedTabsDataPlane', () => ({
  getBackgroundSavedTabsDataPlane: () => dataPlane,
}))

afterEach(() => {
  window.location.hash = ''
})

it('本番の保存先から隠れた URL を探し、指定した URL だけを戻す', async () => {
  await expect(listHiddenUrls()).resolves.toHaveLength(1)
  await expect(relistHiddenUrls(['url'])).resolves.toBe(1)

  expect(dataPlane.relistHiddenUrls).toHaveBeenCalledExactlyOnceWith(['url'])
})

it.each([
  ['#/saved-tabs?mode=domain', true],
  ['#/saved-tabs', true],
  ['#/saved-tabs?review=1', false],
  ['#/options', false],
  ['', false],
])(
  '画面 %s では、画面の読み取りを待つかを %s にする',
  async (hash, waitForPageRead) => {
    window.location.hash = hash

    await listHiddenUrls()

    expect(dataPlane.listHiddenUrls).toHaveBeenLastCalledWith({
      waitForPageRead,
    })
  },
)
