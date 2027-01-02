import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import type {
  SettingsEditorPort,
  UserSettings,
} from '@/contexts/settings/application/ports/SettingsEditorPort'
import { useI18n } from '@/features/i18n/context/I18nProvider'

const normalizeExcludePattern = (pattern: string) => pattern.trim()

export const useSettings = (editor: SettingsEditorPort) => {
  const {
    defaults: defaultSettings,
    read: readUserSettingsStrict,
    save: saveUserSettings,
    resetInvalid: resetInvalidUserSettings,
  } = editor
  const { t } = useI18n()
  const [settingsState, setSettingsState] = useState({
    isLoading: true,
    settings: defaultSettings,
  })
  const { isLoading, settings } = settingsState
  const [loadError, setLoadError] = useState<'invalid' | 'unavailable' | null>(
    null,
  )
  const settingsReadyRef = useRef(false)
  const loadErrorRef = useRef<'invalid' | 'unavailable' | null>(null)
  const [excludePatternInput, setExcludePatternInput] = useState('')
  const settingsRef = useRef(settings)
  const persistedSettingsRef = useRef(settings)
  const setSettings = (nextSettings: React.SetStateAction<UserSettings>) => {
    const resolvedSettings =
      typeof nextSettings === 'function'
        ? nextSettings(settingsRef.current)
        : nextSettings
    settingsRef.current = resolvedSettings
    setSettingsState((prev) => ({
      ...prev,
      settings: resolvedSettings,
    }))
  }

  const retrySaveSettings = async (
    failedSettings: UserSettings,
    rollbackSettings: UserSettings,
  ) => {
    if (!settingsReadyRef.current) {
      return
    }
    settingsRef.current = failedSettings
    setSettings(failedSettings)

    try {
      await saveUserSettings(failedSettings)
      persistedSettingsRef.current = failedSettings
    } catch (error) {
      console.error('設定の再保存エラー:', error)
      settingsRef.current = rollbackSettings
      setSettings(rollbackSettings)
      notifySaveError(failedSettings, rollbackSettings)
    }
  }

  const notifySaveError = (
    failedSettings: UserSettings,
    rollbackSettings: UserSettings,
  ) => {
    toast.error(t('options.settingsSave.error'), {
      action: {
        label: t('options.settingsSave.retry'),
        // eslint-disable-next-line typescript/no-misused-promises
        onClick: async () =>
          retrySaveSettings(failedSettings, rollbackSettings),
      },
    })
  }

  const handleSaveFailure = (
    error: unknown,
    message: string,
    failedSettings: UserSettings,
    rollbackSettings: UserSettings,
  ) => {
    console.error(message, error)
    settingsRef.current = rollbackSettings
    setSettings(rollbackSettings)
    notifySaveError(failedSettings, rollbackSettings)
  }

  const retryLoadSettings = useCallback(async () => {
    settingsReadyRef.current = false
    try {
      const result = await readUserSettingsStrict()
      if (!('settings' in result)) {
        loadErrorRef.current = result.status
        setLoadError(result.status)
        setSettingsState((prev) => ({ ...prev, isLoading: false }))
        return
      }
      settingsRef.current = result.settings
      persistedSettingsRef.current = result.settings
      settingsReadyRef.current = true
      loadErrorRef.current = null
      setLoadError(null)
      setSettingsState({ isLoading: false, settings: result.settings })
    } catch {
      console.error('設定の読み込みに失敗しました')
      loadErrorRef.current = 'unavailable'
      setLoadError('unavailable')
      settingsRef.current = defaultSettings
      setSettingsState({ isLoading: false, settings: defaultSettings })
    }
  }, [readUserSettingsStrict, defaultSettings])

  const resetInvalidSettings = async () => {
    if (loadErrorRef.current !== 'invalid') {
      return
    }
    try {
      await resetInvalidUserSettings()
      await retryLoadSettings()
    } catch {
      loadErrorRef.current = 'unavailable'
      setLoadError('unavailable')
    }
  }

  useEffect(() => {
    void Promise.resolve().then(retryLoadSettings)
  }, [retryLoadSettings])

  useEffect(
    () =>
      editor.subscribe((result) => {
        if (!('settings' in result)) {
          void retryLoadSettings()
          return
        }
        settingsReadyRef.current = true
        loadErrorRef.current = null
        setLoadError(null)
        persistedSettingsRef.current = result.settings
        setSettings(result.settings)
      }),
    [editor, retryLoadSettings],
  )

  const handleSaveSettings = async () => {
    if (!settingsReadyRef.current) {
      return false
    }
    const rollbackSettings = persistedSettingsRef.current
    // 保存する前に空の行を除外
    const cleanSettings = {
      ...settingsRef.current,
      excludePatterns: settingsRef.current.excludePatterns.filter((p) =>
        normalizeExcludePattern(p),
      ),
    }

    settingsRef.current = cleanSettings
    setSettings(cleanSettings)

    try {
      await saveUserSettings(cleanSettings)
      persistedSettingsRef.current = cleanSettings
      return true
    } catch (error) {
      handleSaveFailure(
        error,
        '設定の保存エラー:',
        cleanSettings,
        rollbackSettings,
      )
      return false
    }
  }

  const updateSetting = async <K extends keyof UserSettings>(
    key: K,
    value: UserSettings[K],
  ) => {
    if (!settingsReadyRef.current) {
      return false
    }
    const rollbackSettings = settingsRef.current
    const newSettings = {
      ...settingsRef.current,
      [key]: value,
    }

    settingsRef.current = newSettings
    setSettings(newSettings)

    try {
      await saveUserSettings(newSettings)
      persistedSettingsRef.current = newSettings
      return true
    } catch (error) {
      handleSaveFailure(
        error,
        `設定の保存エラー (${key}):`,
        newSettings,
        rollbackSettings,
      )
      return false
    }
  }

  const handleExcludePatternsChange = (
    e: React.ChangeEvent<HTMLTextAreaElement>,
  ) => {
    // 空の行も含めて全ての行を保持
    const patterns = e.target.value.split('\n')
    setSettings((prev) => ({
      ...prev,
      excludePatterns: patterns,
    }))
  }

  const handleExcludePatternsBlur = () => {
    void handleSaveSettings()
  }

  const handleExcludePatternInputChange = (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    setExcludePatternInput(e.target.value)
  }

  const addExcludePattern = async () => {
    if (!settingsReadyRef.current) {
      return false
    }
    const trimmedPattern = normalizeExcludePattern(excludePatternInput)

    if (!trimmedPattern) {
      setExcludePatternInput('')
      return false
    }

    const hasDuplicate = settingsRef.current.excludePatterns.some(
      (pattern) => normalizeExcludePattern(pattern) === trimmedPattern,
    )
    if (hasDuplicate) {
      return false
    }

    const rollbackSettings = settingsRef.current
    const newSettings = {
      ...settingsRef.current,
      excludePatterns: [...settingsRef.current.excludePatterns, trimmedPattern],
    }

    settingsRef.current = newSettings
    setSettings(newSettings)

    try {
      await saveUserSettings(newSettings)
      persistedSettingsRef.current = newSettings
      setExcludePatternInput('')
      return true
    } catch (error) {
      handleSaveFailure(
        error,
        '除外パターンの追加エラー:',
        newSettings,
        rollbackSettings,
      )
      return false
    }
  }

  const removeExcludePattern = async (patternToRemove: string) => {
    if (!settingsReadyRef.current) {
      return false
    }
    const targetPattern = normalizeExcludePattern(patternToRemove)
    const rollbackSettings = settingsRef.current
    const newSettings = {
      ...settingsRef.current,
      excludePatterns: settingsRef.current.excludePatterns.filter(
        (pattern) => normalizeExcludePattern(pattern) !== targetPattern,
      ),
    }

    settingsRef.current = newSettings
    setSettings(newSettings)

    try {
      await saveUserSettings(newSettings)
      persistedSettingsRef.current = newSettings
      return true
    } catch (error) {
      handleSaveFailure(
        error,
        '除外パターンの削除エラー:',
        newSettings,
        rollbackSettings,
      )
      return false
    }
  }

  return {
    addExcludePattern,
    excludePatternInput,
    handleExcludePatternInputChange,
    handleExcludePatternsBlur,
    handleExcludePatternsChange,
    handleSaveSettings,
    isLoading,
    loadError,
    retryLoadSettings,
    resetInvalidSettings,
    removeExcludePattern,
    setExcludePatternInput,
    setSettings,
    settings,
    updateSetting,
  }
}
