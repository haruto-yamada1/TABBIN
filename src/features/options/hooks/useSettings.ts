import { createSettingsEditor } from '@/app/composition/createSettingsEditor'
import { useSettings as useSettingsWithPort } from '@/contexts/settings/presentation/useSettings'

const editor = createSettingsEditor()
export const useSettings = () => useSettingsWithPort(editor)
