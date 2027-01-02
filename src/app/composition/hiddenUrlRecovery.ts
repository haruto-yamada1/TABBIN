import type { HiddenSavedUrl } from '@/contexts/saved-tabs/application/ports/BackgroundSavedTabsDataPlanePort'

import { getBackgroundSavedTabsDataPlane } from './backgroundSavedTabsDataPlane'

/** 保存一覧の画面は必ず一覧を読む。見直しの画面は同じパスでも別の画面。 */
const isSavedTabsPage = (): boolean => {
  const [pathname, search] = window.location.hash.slice(1).split('?')
  return (
    pathname === '/saved-tabs' &&
    new URLSearchParams(search).get('review') !== '1'
  )
}

export const listHiddenUrls = async (): Promise<readonly HiddenSavedUrl[]> =>
  getBackgroundSavedTabsDataPlane().listHiddenUrls({
    waitForPageRead: isSavedTabsPage(),
  })

/** 隠れた URL を一覧へ戻す。利用者がボタンを押したときだけ呼ぶこと。 */
export const relistHiddenUrls = async (
  ids: readonly string[],
): Promise<number> => getBackgroundSavedTabsDataPlane().relistHiddenUrls(ids)
