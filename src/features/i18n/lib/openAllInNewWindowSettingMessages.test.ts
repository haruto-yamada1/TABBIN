import { describe, expect, it } from 'vitest'

import { getMessage } from './language'

describe('「すべて開く」を新しいウィンドウで開く設定の文言', () => {
  it.each([
    {
      language: 'ja' as const,
      name: '「すべて開く」を新しいウィンドウで開く',
      description:
        'オンにすると、「すべて開く」ボタンで新しいウィンドウを作成し、タブを開きます。',
    },
    {
      language: 'en' as const,
      name: 'Open all tabs in a new window',
      description:
        'When enabled, the "Open all" button opens tabs in a new window.',
    },
  ])(
    '$language の名前は説明と同じ動きを指す',
    ({ language, name, description }) => {
      expect(getMessage(language, 'options.autoDelete.allWindows')).toBe(name)
      expect(
        getMessage(language, 'options.autoDelete.allWindowsDescription'),
      ).toBe(description)
    },
  )
})
