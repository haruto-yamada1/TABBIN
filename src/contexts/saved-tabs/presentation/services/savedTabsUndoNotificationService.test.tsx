// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Toaster } from '@/components/ui/sonner'
import { UNDO_TOAST_DURATION_MS } from '@/components/ui/undo-toast'

import { showOpenedUrlsUndoToast } from './savedTabsUndoNotificationService'

const restoreOpenedUrlsSnapshotView = vi.fn(async () => ({ savedTabs: [] }))

const notifyDeletion = async () => {
  render(<Toaster />)
  await act(async () => {
    showOpenedUrlsUndoToast({
      count: 1,
      refreshTabGroupsWithUrls: vi.fn(async () => []),
      savedTabsUseCases: { restoreOpenedUrlsSnapshotView },
      setCustomProjects: vi.fn(),
      snapshot: { savedTabs: [], urlRecords: [] },
      t: (key) => key,
    })
    await vi.advanceTimersByTimeAsync(0)
  })
}

const advance = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

const queryUndoButton = () =>
  screen.queryByRole('button', { name: 'common.undo' })

describe('ドメインモードの「元に戻す」の表示時間 (#1278)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        addEventListener: vi.fn(),
        matches: false,
        removeEventListener: vi.fn(),
      })),
    )
  })

  afterEach(async () => {
    toast.dismiss()
    await advance(1000)
    cleanup()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('10秒が経つ直前まで表示し、そのあと閉じる', async () => {
    await notifyDeletion()

    await advance(UNDO_TOAST_DURATION_MS - 500)
    expect(queryUndoButton()).not.toBeNull()

    await advance(1500)
    expect(queryUndoButton()).toBeNull()
  })

  it('Alt+T と Tab と Enter で、時間内に実行できる', async () => {
    const user = userEvent.setup({
      advanceTimers: (ms) => vi.advanceTimersByTime(ms),
    })
    await notifyDeletion()
    await advance(UNDO_TOAST_DURATION_MS - 1000)

    await user.keyboard('{Alt>}t{/Alt}')
    await user.tab()
    await user.tab()
    expect(queryUndoButton()).toHaveFocus()
    await user.keyboard('{Enter}')

    expect(restoreOpenedUrlsSnapshotView).toHaveBeenCalledOnce()
  })
})
