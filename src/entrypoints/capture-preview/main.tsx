import { ThemeProvider } from '@/components/ThemeProvider'
import { I18nProvider } from '@/features/i18n/context/I18nProvider'
import { mountToElement } from '@/lib/react/render-root'

import { CapturePreviewDialog } from './capturePreviewDialog'

// eslint-disable-next-line import/no-unassigned-import
import '@/assets/global.css'

mountToElement(
  'app',
  <ThemeProvider>
    <I18nProvider repairStoredSettings={false}>
      <CapturePreviewDialog />
    </I18nProvider>
  </ThemeProvider>,
  'Capture preview container unavailable',
)
