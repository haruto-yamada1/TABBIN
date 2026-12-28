import type {
  UserSettings,
  OptionsEditorPort,
} from './ports/SettingsEditorPort'

// Re-read before merging one edit, preserving changes from other settings screens.
export const createOptionsActions = (port: OptionsEditorPort) => {
  const update = async (
    patch: (current: UserSettings) => Partial<UserSettings>,
  ) => {
    const current = await port.readCurrent()
    const updated = { ...current, ...patch(current) }
    await port.save(updated)
    return updated
  }
  return {
    setAutoDeletePeriod: async (
      autoDeletePeriod: UserSettings['autoDeletePeriod'],
    ) => update(() => ({ autoDeletePeriod })),
    applyColorPreset: async (colors: Record<string, string>) =>
      update(() => ({ colors: { ...colors } })),
    setColor: async (key: string, value: string) =>
      update((current) => ({ colors: { ...current.colors, [key]: value } })),
    resetColors: async () => {
      const updated = await update(() => ({ colors: {} }))
      await port.resetTheme()
      return updated
    },
  }
}
