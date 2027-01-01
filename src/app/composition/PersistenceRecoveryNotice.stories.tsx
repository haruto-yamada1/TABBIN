// @covers app/composition/PersistenceRecoveryNotice.tsx
import type { Meta, StoryObj } from '@storybook/react'

import type {
  PersistenceRecoveryControllerPort,
  PersistenceRecoveryState,
} from '@/contexts/saved-tabs/application/ports/PersistenceBootstrapPort'
import { StoredLanguageProvider as I18nProvider } from '@/features/i18n/context/StoredLanguageProvider'

import { PersistenceRecoveryNotice } from './PersistenceRecoveryNotice'

const recoveryState = {
  errorCode: 'PERSISTENCE_RECOVERY_REQUIRED',
  status: 'unavailable',
} satisfies PersistenceRecoveryState

const repairableState = {
  ...recoveryState,
  canRepair: true,
} satisfies PersistenceRecoveryState

const createRecovery = (
  state: PersistenceRecoveryState,
): PersistenceRecoveryControllerPort => ({
  clear: () => undefined,
  getSnapshot: () => state,
  reportUnavailable: () => undefined,
  retry: async () => undefined,
  subscribe: () => () => undefined,
})

const recovery = createRecovery(recoveryState)
const repairableRecovery = createRecovery(repairableState)

export default {
  component: PersistenceRecoveryNotice,
  render: () => (
    <I18nProvider>
      <PersistenceRecoveryNotice recovery={recovery} />
    </I18nProvider>
  ),
  title: 'App/PersistenceRecoveryNotice',
} satisfies Meta<typeof PersistenceRecoveryNotice>

type Story = StoryObj<typeof PersistenceRecoveryNotice>

export const DatabaseFailure: Story = {}

export const RepairableData: Story = {
  render: () => (
    <I18nProvider>
      <PersistenceRecoveryNotice recovery={repairableRecovery} />
    </I18nProvider>
  ),
}
