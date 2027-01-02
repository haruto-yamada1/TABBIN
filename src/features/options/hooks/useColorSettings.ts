import { toast } from 'sonner'

import { optionsActions } from '@/app/composition/optionsPreferences'
import { useTheme } from '@/components/ThemeProvider'
import { colorOptions } from '@/constants/colorOptions'
import type { ColorPreset } from '@/constants/colorPresets'
import type { UserSettings } from '@/contexts/settings/public-api'
import { useI18n } from '@/features/i18n/context/I18nProvider'

export const useColorSettings = (
  settings: UserSettings,
  setSettings: React.Dispatch<React.SetStateAction<UserSettings>>,
) => {
  const { setTheme } = useTheme()
  const { t } = useI18n()
  const previousColors = settings.colors ?? {}

  const restoreColors = async (savedSettings: UserSettings) => {
    try {
      const restoredSettings =
        await optionsActions.applyColorPreset(previousColors)
      setSettings(restoredSettings)
    } catch (rollbackError) {
      console.error('カラー設定の復旧エラー:', rollbackError)
      setSettings(savedSettings)
    }
  }

  const saveColorsWithUserTheme = async (
    saveColors: () => Promise<UserSettings>,
  ): Promise<UserSettings> => {
    let savedSettings: UserSettings | null = null
    try {
      savedSettings = await saveColors()
      await setTheme('user')
      return savedSettings
    } catch (error) {
      if (savedSettings !== null) {
        await restoreColors(savedSettings)
      }
      throw error
    }
  }

  // カラー設定ハンドラ
  const handleColorChange = async (key: string, value: string) => {
    try {
      const newSettings = await saveColorsWithUserTheme(async () =>
        optionsActions.setColor(key, value),
      )
      setSettings(newSettings)

      // ライブプレビュー: 即座にCSS変数を更新
      document.documentElement.style.setProperty(`--${key}`, value)
      return true
    } catch (error) {
      console.error(`カラー ${key} 保存エラー:`, error)
      toast.error(t('options.color.saveError'))
      return false
    }
  }

  // カラー設定をリセットするハンドラ
  const handleResetColors = async () => {
    try {
      // 色設定を削除した新しい設定を作成
      const newSettings = await optionsActions.resetColors()
      setSettings(newSettings)

      // CSS変数をリセット（デフォルトテーマに戻す）
      for (const { key } of colorOptions) {
        document.documentElement.style.removeProperty(`--${key}`)
      }

      // resetColors がテーマを system として保存済みなので画面状態だけ同期する
      await setTheme('system', { persist: false })
      // 成功メッセージを表示
      toast.success(t('options.color.resetSuccess'))
      return true
    } catch (error) {
      console.error('カラーリセットエラー:', error)
      toast.error(t('options.color.resetError'))
      return false
    }
  }

  // 配色プリセットを全体へ即時適用するハンドラ
  const handleApplyPreset = async (preset: ColorPreset) => {
    const presetColors = preset.colors
    if (presetColors === null) {
      return handleResetColors()
    }
    try {
      const newSettings = await saveColorsWithUserTheme(async () =>
        optionsActions.applyColorPreset(presetColors),
      )
      setSettings(newSettings)

      // ライブプレビュー: プリセットの全CSS変数を即座に更新
      for (const [key, value] of Object.entries(presetColors)) {
        document.documentElement.style.setProperty(`--${key}`, value)
      }

      toast.success(t('options.color.presetApplied'))
      return true
    } catch (error) {
      console.error('カラープリセット保存エラー:', error)
      toast.error(t('options.color.presetError'))
      return false
    }
  }

  return {
    handleApplyPreset,
    handleColorChange,
    handleResetColors,
  }
}
