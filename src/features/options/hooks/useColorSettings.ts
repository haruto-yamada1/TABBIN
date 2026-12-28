import { toast } from 'sonner'

import { optionsActions } from '@/app/composition/optionsPreferences'
import { useTheme } from '@/components/ThemeProvider'
import { colorOptions } from '@/constants/colorOptions'
import type { UserSettings } from '@/contexts/settings/public-api'
import { useI18n } from '@/features/i18n/context/I18nProvider'

export const useColorSettings = (
  setSettings: React.Dispatch<React.SetStateAction<UserSettings>>,
) => {
  const { setTheme } = useTheme()
  const { t } = useI18n()
  // カラー設定ハンドラ
  const handleColorChange = async (key: string, value: string) => {
    try {
      const newSettings = await optionsActions.setColor(key, value)
      setSettings(newSettings)

      // カラー変更時に自動的にユーザー設定モードに切り替え
      setTheme('user')

      // ライブプレビュー: 即座にCSS変数を更新
      document.documentElement.style.setProperty(`--${key}`, value)
      return true
    } catch (error) {
      console.error(`カラー ${key} 保存エラー:`, error)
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

      setTheme('system')
      // 成功メッセージを表示
      toast.success(t('options.color.resetSuccess'))
      return true
    } catch (error) {
      console.error('カラーリセットエラー:', error)
      toast.error(t('options.color.resetError'))
      return false
    }
  }

  return {
    handleColorChange,
    handleResetColors,
  }
}
