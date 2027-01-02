// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { MemoryI18nProvider } from '@/features/i18n/context/MemoryI18nProvider'
import type { OpenTab } from '@/lib/browser/open-tabs-page'

import { OpenTabsPage } from './OpenTabsPage'

const { observe, save, stop } = vi.hoisted(() => ({
  observe: vi.fn<(publish: (tabs: OpenTab[] | null) => void) => () => void>(),
  save: vi.fn(),
  stop: vi.fn(),
}))
vi.mock('@/lib/browser/open-tabs-page', () => ({
  observeOpenTabs: observe,
  focusOpenTab: vi.fn(),
}))
vi.mock('@/lib/background/extension-actions', () => ({ saveOpenTabs: save }))

const tab: OpenTab = {
  id: 1,
  windowId: 5,
  windowNumber: 1,
  hostname: 'docs.test',
  title: 'Guide',
  url: 'https://docs.test/',
  pinned: false,
  excluded: undefined,
}
const mount = () => {
  observe.mockReturnValue(stop)
  render(
    <MemoryI18nProvider>
      <OpenTabsPage />
    </MemoryI18nProvider>,
  )
  return (tabs: OpenTab[] | null) => {
    act(() => {
      observe.mock.calls.at(-1)?.[0](tabs)
    })
  }
}

describe('OpenTabsPage', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('distinguishes unavailable data, an empty browser and an empty search', async () => {
    const user = userEvent.setup()
    const publish = mount()
    expect(screen.getByText('Loading tabs…')).toBeVisible()
    publish(null)
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(stop).toHaveBeenCalledOnce()
    publish([])
    expect(screen.getByText('No open tabs')).toBeVisible()
    publish([tab])
    await user.type(screen.getByRole('searchbox'), 'missing')
    expect(screen.getByText('No matching tabs')).toBeVisible()
  })

  it('keeps selection on title changes but drops it on navigation or moving to another window', async () => {
    const user = userEvent.setup()
    const publish = mount()
    publish([tab])
    const all = screen.getByRole('checkbox', { name: 'Select all' })
    const close = screen.getByRole('button', { name: 'Save and close tabs' })
    await user.click(all)
    publish([{ ...tab, title: 'Renamed' }])
    expect(close).toBeEnabled()
    publish([{ ...tab, windowId: 7 }])
    expect(close).toBeDisabled()
    await user.click(all)
    publish([{ ...tab, windowId: 7, url: 'https://docs.test/other' }])
    expect(close).toBeDisabled()
  })

  it('selects eligible rows only, locks during saving, and preserves selection on failure', async () => {
    const user = userEvent.setup()
    const publish = mount()
    publish([
      tab,
      { ...tab, id: 2, title: 'Locked', pinned: true, excluded: 'pinned' },
    ])
    const all = screen.getByRole('checkbox', { name: 'Select all' })
    expect(
      screen.getByRole('checkbox', { name: 'Select Locked' }),
    ).toBeDisabled()
    await user.click(all)
    const pending = Promise.withResolvers<unknown>()
    save.mockReturnValueOnce(pending.promise)
    const submit = screen.getByRole('button', { name: /^Save$/ })
    await user.click(submit)
    expect(save).toHaveBeenCalledExactlyOnceWith([tab], false)
    expect(submit).toBeDisabled()
    expect(all).toBeDisabled()
    await act(async () => {
      pending.resolve({
        saved: 0,
        failed: 1,
        unverifiedTitle: 1,
        closed: 0,
        skipped: 0,
      })
      await pending.promise
    })
    expect(screen.getByRole('status')).toHaveTextContent(
      'Saved: 0 · Failed: 1 · Skipped: 0 · Closed: 0 Not saved and left open: 1. TABBIN could not confirm the original titles',
    )
    expect(all).toBeChecked()
    expect(submit).toBeEnabled()
  })
})
