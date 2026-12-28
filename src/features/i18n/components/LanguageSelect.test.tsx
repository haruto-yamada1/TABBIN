// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useI18n } from '@/features/i18n/context/I18nProvider'
import { MemoryI18nProvider } from '@/features/i18n/context/MemoryI18nProvider'
import { StoredLanguageProvider as I18nProvider } from '@/features/i18n/context/StoredLanguageProvider'
import { defaultSettings } from '@/lib/storage/settings'

import { LanguageSelect } from './LanguageSelect'

const mockedSettings = vi.hoisted(() => ({
  getUserSettings: vi.fn(),
  saveUserSettings: vi.fn(),
}))

vi.mock('@/lib/storage/settings', async () => {
  // eslint-disable-next-line typescript/consistent-type-imports
  const actual = await vi.importActual<typeof import('@/lib/storage/settings')>(
    '@/lib/storage/settings',
  )

  return {
    ...actual,
    getUserSettings: mockedSettings.getUserSettings,
    requireUserSettings: mockedSettings.getUserSettings,
    saveUserSettings: mockedSettings.saveUserSettings,
  }
})

vi.mock('@/components/ui/select', () => ({
  Select: ({
    children,
    onValueChange,
    value,
  }: {
    children: React.ReactNode
    onValueChange?: (value: string) => void
    value?: string
  }) => (
    <select
      aria-label='language-select'
      onChange={(event) => onValueChange?.(event.target.value)}
      value={value}
    >
      {children}
    </select>
  ),
  SelectContent: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  SelectItem: ({
    children,
    value,
  }: {
    children: React.ReactNode
    value: string
  }) => <option value={value}>{children}</option>,
  SelectTrigger: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  SelectValue: () => null,
}))

const MessageProbe = () => {
  const { t } = useI18n()
  return <div>{t('sidebar.chat')}</div>
}

describe('LanguageSelect', () => {
  afterEach(() => {
    cleanup()
  })

  it('選択変更で表示言語を切り替え、設定を保存する', async () => {
    const user = userEvent.setup()
    mockedSettings.getUserSettings.mockResolvedValue({
      ...defaultSettings,
      language: 'system',
    })
    mockedSettings.saveUserSettings.mockResolvedValue(undefined)
    Object.defineProperty(window.navigator, 'language', {
      configurable: true,
      value: 'ja-JP',
    })

    render(
      <I18nProvider>
        <LanguageSelect />
        <MessageProbe />
      </I18nProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('チャット')).toBeTruthy()
    })

    await user.selectOptions(screen.getByLabelText('language-select'), 'en')

    await waitFor(() => {
      expect(screen.getByText('Chat')).toBeTruthy()
    })
    expect(mockedSettings.saveUserSettings).toHaveBeenCalledWith({
      ...defaultSettings,
      language: 'en',
    })
  })

  it('日本語UIでは System 選択肢が日本語になり、言語名は原語表記で統一される', () => {
    render(
      <MemoryI18nProvider initialLanguage='ja'>
        <LanguageSelect />
      </MemoryI18nProvider>,
    )

    expect(screen.getByRole('option', { name: 'システム設定' })).toBeTruthy()
    expect(screen.getByRole('option', { name: '日本語' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'English' })).toBeTruthy()
  })
})
