import { useSettings as useSettingsWithPort } from '@/contexts/settings/presentation/useSettings'

import { createSettingsEditor } from './createSettingsEditor'

const editor = createSettingsEditor()

/** SettingsEditorPort を注入済みの設定編集 hook。Options UI はこの composition 経由でのみ利用する。 */
export const useSettings = () => useSettingsWithPort(editor)
