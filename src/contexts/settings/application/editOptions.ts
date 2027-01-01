import type {
  UserSettings,
  OptionsEditorPort,
} from './ports/SettingsEditorPort'

// Re-read before merging one edit, preserving changes from other settings screens.
export const createOptionsActions = (port: OptionsEditorPort) => {
  const update = async (
    patch: (current: UserSettings) => Partial<UserSettings>,
    save = port.save,
  ) => {
    const current = await port.readCurrent()
    const updated = { ...current, ...patch(current) }
    await save(updated)
    return updated
  }
  return {
    setAutoDeletePeriod: async (
      autoDeletePeriod: UserSettings['autoDeletePeriod'],
    ) => update(() => ({ autoDeletePeriod }), port.saveChosenAutoDeletePeriod),
    applyColorPreset: async (colors: Record<string, string>) =>
      update(() => ({ colors: { ...colors } })),
    setColor: async (key: string, value: string) =>
      update((current) => ({ colors: { ...current.colors, [key]: value } })),
    resetColors: async () => {
      const current = await port.readCurrent()
      const updated = { ...current, colors: {} }
      await port.save(updated)
      try {
        await port.resetTheme()
      } catch (error) {
        try {
          await port.save(current)
        } catch (rollbackError) {
          throw new AggregateError(
            [error, rollbackError],
            'Failed to reset colors and restore previous colors',
            { cause: rollbackError },
          )
        }
        throw error
      }
      return updated
    },
  }
}
