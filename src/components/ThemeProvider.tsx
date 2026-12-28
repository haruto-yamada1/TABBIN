import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
} from 'react'
import { z } from 'zod'

import { colorOptions } from '@/constants/colorOptions'
import { toFontScaleValue } from '@/constants/fontSize'
import type { StorageChange } from '@/lib/browser/chrome-storage'
import {
  getChromeStorageLocal,
  getChromeStorageOnChanged,
  warnMissingChromeStorage,
} from '@/lib/browser/chrome-storage'

const themeSettingsSchema = z.object({
  colors: z.record(z.string(), z.string()).optional(),
  fontSizePercent: z.number().optional(),
})

export type Theme = 'dark' | 'light' | 'system' | 'user'

type SetThemeOptions = {
  readonly persist?: boolean
}

const isTheme = (v: unknown): v is Theme =>
  typeof v === 'string' &&
  (v === 'dark' || v === 'light' || v === 'system' || v === 'user')
type ThemeProviderProps = {
  children: React.ReactNode
  defaultTheme?: Theme
  storageKey?: string
}
type ThemeProviderState = {
  theme: Theme
  setTheme: (theme: Theme, options?: SetThemeOptions) => Promise<void>
}
const initialState: ThemeProviderState = {
  setTheme: async () => {
    await Promise.resolve()
  },
  theme: 'system',
}
const ThemeProviderContext = createContext<ThemeProviderState>(initialState)

const clearUserThemeColors = (root: HTMLElement) => {
  for (const { key } of colorOptions) {
    root.style.removeProperty(`--${key}`)
  }
}

const applyUserSettingsToRoot = (
  root: HTMLElement,
  value?: unknown,
  shouldApplyColors = false,
) => {
  const { data: userSettings } = themeSettingsSchema.safeParse(value)
  root.style.setProperty(
    '--app-font-scale',
    toFontScaleValue(userSettings?.fontSizePercent),
  )

  if (!shouldApplyColors) {
    clearUserThemeColors(root)
    return
  }

  clearUserThemeColors(root)
  const { colors = {} } = userSettings ?? {}
  for (const [key, val] of Object.entries(colors)) {
    root.style.setProperty(`--${key}`, val)
  }
}

export const ThemeProvider = ({
  children,
  defaultTheme = 'system',
  storageKey = 'tab-manager-theme',
  ...props
}: ThemeProviderProps) => {
  const [theme, setThemeState] = useReducer(
    (_state: Theme, nextTheme: Theme) => nextTheme,
    defaultTheme,
  )

  // 初期化時にChrome Storageから設定を読み込む
  useEffect(() => {
    let cancelled = false
    const storageLocal = getChromeStorageLocal()
    if (storageLocal) {
      storageLocal
        .get(storageKey)
        .then((result) => {
          if (cancelled) {
            return
          }
          const stored = result[storageKey]
          if (isTheme(stored)) {
            setThemeState(stored)
          }
        })
        .catch(() => {})
    } else {
      warnMissingChromeStorage('テーマ読み込み')
    }

    // ストレージの変更を監視
    const handleStorageChange = (
      changes: Record<string, StorageChange>,
      areaName: string,
    ) => {
      const change = changes[storageKey]
      if (
        areaName === 'local' &&
        Object.hasOwn(changes, storageKey) &&
        change &&
        isTheme(change.newValue)
      ) {
        setThemeState(change.newValue)
      }
    }
    const storageOnChanged = getChromeStorageOnChanged()
    if (!storageOnChanged) {
      warnMissingChromeStorage('テーマ変更監視')
      return () => {
        cancelled = true
      }
    }
    storageOnChanged.addListener(handleStorageChange)
    return () => {
      cancelled = true
      storageOnChanged.removeListener(handleStorageChange)
    }
  }, [storageKey])
  useEffect(() => {
    const root = window.document.documentElement
    // ライト/ダークのクラス除去
    root.classList.remove('light', 'dark')
    applyUserSettingsToRoot(root)
    if (theme === 'system') {
      const systemTheme = window.matchMedia('(prefers-color-scheme: dark)')
        .matches
        ? 'dark'
        : 'light'
      root.classList.add(systemTheme)
    } else if (theme === 'user') {
      const storageLocal = getChromeStorageLocal()
      if (!storageLocal) {
        warnMissingChromeStorage('ユーザーテーマ適用')
        return
      }
      storageLocal
        .get('userSettings')
        .then((result) => {
          applyUserSettingsToRoot(root, result.userSettings, true)
        })
        .catch(() => {})
      return
    } else {
      // Dark または light モードの直接適用
      root.classList.add(theme)
    }

    const storageLocal = getChromeStorageLocal()
    if (!storageLocal) {
      return
    }
    storageLocal
      .get('userSettings')
      .then((result) => {
        applyUserSettingsToRoot(root, result.userSettings)
      })
      .catch(() => {})
  }, [theme])

  // ユーザー設定のカラー変更を監視し、即座にCSS変数を更新
  useEffect(() => {
    const listener = (
      changes: Record<string, StorageChange>,
      areaName: string,
    ) => {
      const settingsChange = changes.userSettings
      if (
        areaName === 'local' &&
        Object.hasOwn(changes, 'userSettings') &&
        settingsChange
      ) {
        const root = window.document.documentElement
        applyUserSettingsToRoot(root, settingsChange.newValue, theme === 'user')
      }
    }
    const storageOnChanged = getChromeStorageOnChanged()
    if (!storageOnChanged) {
      warnMissingChromeStorage('ユーザーテーマ色監視')
      return () => {}
    }
    storageOnChanged.addListener(listener)
    return () => {
      storageOnChanged.removeListener(listener)
    }
  }, [theme])
  const setTheme = useCallback(
    async (nextTheme: Theme, { persist = true }: SetThemeOptions = {}) => {
      if (persist) {
        // Chrome Storageに保存してから画面状態を更新する。
        const storageLocal = getChromeStorageLocal()
        if (storageLocal) {
          await storageLocal.set({
            [storageKey]: nextTheme,
          })
        } else {
          warnMissingChromeStorage('テーマ保存')
        }
      }
      setThemeState(nextTheme)
    },
    [storageKey],
  )
  const value = useMemo(
    () => ({
      setTheme,
      theme,
    }),
    [theme, setTheme],
  )
  return (
    <ThemeProviderContext.Provider {...props} value={value}>
      {children}
    </ThemeProviderContext.Provider>
  )
}
/**
 * テーマコンテキストにアクセスするためのカスタムフック
 * @returns テーマ状態と設定関数
 */
const useThemeContext = (): ThemeProviderState | undefined =>
  use(ThemeProviderContext)

export const useTheme = (): ThemeProviderState => {
  const context = useThemeContext()
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider')
  }
  return context
}
