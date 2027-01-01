import { getPersistenceRecoveryController } from '@/app/composition/createPersistenceRecoveryController'
import { createSavedTabsPresentationComposition } from '@/app/composition/createSavedTabsUseCases'
import { getPersistenceBootstrapRuntime } from '@/app/composition/persistenceBootstrap'
import { PersistenceRecoveryNotice } from '@/app/composition/PersistenceRecoveryNotice'
import { exportRenderRecoveryBackup } from '@/app/composition/renderRecoveryExport'
import { ThemeProvider } from '@/components/ThemeProvider'
import { SavedTabsSidePanel } from '@/contexts/saved-tabs/presentation/pages/SavedTabsSidePanel'
import { StoredLanguageProvider } from '@/features/i18n/context/StoredLanguageProvider'
import { handleSaveCurrentTabOnly } from '@/lib/background/extension-actions'
import { mountToElement } from '@/lib/react/render-root'

const composePanel = () => {
  let background = false
  const setBackground = (value: boolean) => {
    background = value
  }
  const save = async () => (await handleSaveCurrentTabOnly()).length > 0
  const composition = createSavedTabsPresentationComposition({
    resolveActive: () => !background,
  })
  return { ...composition, setBackground, save }
}
const start = async () => {
  try {
    await getPersistenceBootstrapRuntime().bootstrap.ready()
  } catch {
    getPersistenceRecoveryController().reportUnavailable(
      'PERSISTENCE_RECOVERY_REQUIRED',
    )
  }
  mountToElement(
    'app',
    <ThemeProvider defaultTheme='system' storageKey='tab-manager-theme'>
      <StoredLanguageProvider repairStoredSettings={false}>
        <PersistenceRecoveryNotice />
        <SavedTabsSidePanel {...composePanel()} />
      </StoredLanguageProvider>
    </ThemeProvider>,
    'Missing side panel root',
    { onExport: exportRenderRecoveryBackup },
  )
}
document.addEventListener('DOMContentLoaded', () => {
  void start()
})
