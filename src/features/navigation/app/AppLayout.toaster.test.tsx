// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/features/navigation/components/ExtensionPageShell', () => ({
  ExtensionPageShell: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}))

vi.mock('@/features/i18n/context/I18nProvider', () => ({
  useI18n: () => ({ language: 'en' }),
}))

import { AppLayout } from './AppLayout'

const renderLayoutAt = (entry: string) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path='*' element={<div>route-content</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )

const showToast = async (message: string) => {
  act(() => {
    toast.error(message)
  })
  await screen.findAllByText(message)
}

describe('AppLayout の通知表示', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    )
  })

  afterEach(() => {
    act(() => {
      toast.dismiss()
    })
    cleanup()
    vi.unstubAllGlobals()
  })

  it.each([
    ['/ai-chat', 'top'],
    ['/open-tabs', 'top'],
    ['/academy', 'top'],
    ['/options', 'top'],
    ['/periodic-execution', 'top'],
    ['/saved-tabs?mode=domain', 'bottom'],
    ['/saved-tabs?review=1', 'bottom'],
    ['/analytics', 'bottom'],
  ])('%s では通知を %s 側に1回だけ表示する', async (entry, y) => {
    renderLayoutAt(entry)

    await showToast(`notice ${entry}`)

    expect(screen.getAllByText(`notice ${entry}`)).toHaveLength(1)
    // 通知の領域は Toaster 1つにつき1つできる。
    const region = screen.getByRole('region', { name: /Notifications/u })
    const toaster = within(region).getByRole('list')
    expect(toaster.getAttribute('data-y-position')).toBe(y)
    expect(toaster.getAttribute('data-x-position')).toBe('right')
  })
})
