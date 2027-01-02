import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { HiddenSavedUrl } from '@/contexts/saved-tabs/application/ports/BackgroundSavedTabsDataPlanePort'
import { coreMessagesEn } from '@/features/i18n/coreMessages.en'

import { HiddenUrlNotice } from './HiddenUrlNotice'

const recovery = vi.hoisted(() => ({
  listHiddenUrls: vi.fn<() => Promise<readonly HiddenSavedUrl[]>>(),
  relistHiddenUrls: vi.fn<(ids: readonly string[]) => Promise<number>>(),
}))
vi.mock('./hiddenUrlRecovery', () => recovery)
vi.mock('@/features/i18n/context/I18nProvider', () => ({
  useI18n: () => ({
    t: (
      key: keyof typeof coreMessagesEn,
      _fallback?: string,
      values: Record<string, string> = {},
    ) =>
      coreMessagesEn[key].replace(
        /\{\{(\w+)\}\}/gu,
        (_match, name: string) => values[name] ?? '',
      ),
  }),
}))

const urls: readonly HiddenSavedUrl[] = [
  { id: 'a', title: 'Page A', url: 'https://example.com/a' },
  { id: 'b', title: '', url: 'https://example.com/b' },
]
const getNotice = async () =>
  screen.findByRole('region', { name: 'Saved URLs missing from the lists' })
const queryNotice = () => screen.queryByRole('region')
const getRelistButton = () =>
  screen.getByRole('button', { name: 'Put back in the lists' })

beforeEach(() => {
  recovery.listHiddenUrls.mockReset().mockResolvedValue(urls)
  recovery.relistHiddenUrls.mockReset().mockResolvedValue(2)
})
afterEach(cleanup)

describe('HiddenUrlNotice', () => {
  it.each([
    ['隠れた URL がない', async () => []],
    [
      '保存データを読めない',
      async () => {
        throw new Error('private')
      },
    ],
  ])('%s場合は何も表示しない', async (_name, list) => {
    recovery.listHiddenUrls.mockImplementation(list)
    render(<HiddenUrlNotice />)

    await waitFor(() => expect(recovery.listHiddenUrls).toHaveBeenCalledOnce())
    await Promise.resolve()

    expect(queryNotice()).toBeNull()
  })

  it('件数と URL を見せ、ボタンを押すまで何も戻さない', async () => {
    const user = userEvent.setup()
    render(<HiddenUrlNotice />)

    expect(await getNotice()).toHaveTextContent(
      'Saved URLs missing from the lists: 2',
    )
    await user.click(screen.getByText('Show URLs'))
    expect(screen.getByText('Page A')).toBeVisible()
    expect(screen.getByText('https://example.com/a')).toBeVisible()
    expect(screen.getAllByText('https://example.com/b')).toHaveLength(1)
    expect(recovery.relistHiddenUrls).not.toHaveBeenCalled()

    await user.click(getRelistButton())

    expect(
      await screen.findByText('URLs put back in the lists: 2'),
    ).toBeVisible()
    expect(recovery.relistHiddenUrls).toHaveBeenCalledExactlyOnceWith([
      'a',
      'b',
    ])
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(queryNotice()).toBeNull()
  })

  it('「あとで」を押すと、何も変えずに閉じる', async () => {
    const user = userEvent.setup()
    render(<HiddenUrlNotice />)
    await getNotice()

    await user.click(screen.getByRole('button', { name: 'Later' }))

    expect(queryNotice()).toBeNull()
    expect(recovery.relistHiddenUrls).not.toHaveBeenCalled()
  })

  it('失敗したら内容を出さずに知らせ、もう一度試せる', async () => {
    const user = userEvent.setup()
    recovery.relistHiddenUrls.mockRejectedValueOnce(new Error('private URL'))
    render(<HiddenUrlNotice />)
    await getNotice()

    await user.click(getRelistButton())

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The URLs could not be put back. Try again.',
    )
    expect(screen.queryByText(/private URL/u)).toBeNull()
    await user.click(getRelistButton())
    expect(
      await screen.findByText('URLs put back in the lists: 2'),
    ).toBeVisible()
  })

  it('処理中は二重に押せず、別の画面が先に戻していれば閉じる', async () => {
    const user = userEvent.setup()
    const pending = Promise.withResolvers<number>()
    recovery.relistHiddenUrls.mockReturnValueOnce(pending.promise)
    render(<HiddenUrlNotice />)
    await getNotice()

    await user.click(getRelistButton())
    expect(getRelistButton()).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Later' })).toBeDisabled()
    pending.resolve(0)

    await waitFor(() => expect(queryNotice()).toBeNull())
  })

  it('URL が多いときは先頭だけを並べ、残りの件数を示す', async () => {
    recovery.listHiddenUrls.mockResolvedValue(
      Array.from({ length: 53 }, (_, index) => ({
        id: String(index),
        title: `Page ${String(index)}`,
        url: `https://example.com/${String(index)}`,
      })),
    )
    render(<HiddenUrlNotice />)

    expect(await getNotice()).toHaveTextContent('And 3 more')
    expect(screen.queryByText('Page 50')).toBeNull()
  })
})
