import { describe, expect, it, vi } from 'vitest'

const mocked = vi.hoisted(() => ({
  show: vi.fn(async () => {}),
}))

vi.mock(
  '@/contexts/extension-runtime/infrastructure/chrome/ChromeNotificationPort',
  () => ({
    createChromeNotificationPort: vi.fn(() => ({ show: mocked.show })),
  }),
)

import { showNotification } from './backgroundNotification'

describe('backgroundNotification', () => {
  it('showNotification は NotificationPort へ title/message を渡す', async () => {
    await showNotification('タイトル', '本文')
    expect(mocked.show).toHaveBeenCalledWith({
      message: '本文',
      title: 'タイトル',
    })
  })
})
