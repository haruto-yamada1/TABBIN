import { createOptionsActions } from '@/contexts/settings/application/editOptions'
import { optionsEditor } from '@/contexts/settings/infrastructure/optionsEditor'
import { normalizeUserSettingsForStorage } from '@/lib/storage/settings'

export const optionsActions = createOptionsActions(optionsEditor)
export const normalizeImportedSettings = (
  settings: Parameters<typeof normalizeUserSettingsForStorage>[0],
) => normalizeUserSettingsForStorage(settings)
