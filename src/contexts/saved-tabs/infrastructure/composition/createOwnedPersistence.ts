import type { IdGeneratorPort } from '@/contexts/saved-tabs/application/ports/IdGeneratorPort'
import type { PersistenceChangePort } from '@/contexts/saved-tabs/application/ports/PersistenceChangePort'
import {
  restrictPersistenceUnitOfWork,
  SAVED_TABS_WRITE_KEYS,
} from '@/contexts/saved-tabs/application/ports/PersistenceV2UnitOfWorkPort'
import { createPersistenceMutationCoordinator } from '@/contexts/saved-tabs/application/services/PersistenceMutationCoordinatorService'
import { createBroadcastChannelPersistenceChangeAdapter } from '@/contexts/saved-tabs/infrastructure/browser/BroadcastChannelPersistenceChangeAdapter'
import { createSystemIdGenerator } from '@/contexts/saved-tabs/infrastructure/browser/SystemIdGeneratorAdapter'
import { IndexedDbPersistenceSnapshotReader } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceSnapshotReader'
import { IndexedDbPersistenceUnitOfWork } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork'
import { logger } from '@/lib/logging/logger'

import { createNotifyingPersistenceV2UnitOfWork } from './createNotifyingPersistenceV2UnitOfWork'
import { getPersistenceBootstrapRuntime } from './persistenceBootstrapRuntime'
import type { PersistenceBootstrapRuntime } from './persistenceBootstrapRuntime'

type Runtime = Pick<
  PersistenceBootstrapRuntime,
  'connectionManager' | 'operationGate'
>

const createWriter = (
  { connectionManager, operationGate }: Runtime,
  changePort: PersistenceChangePort = createBroadcastChannelPersistenceChangeAdapter(),
) =>
  createNotifyingPersistenceV2UnitOfWork({
    changePort,
    idGenerator: createSystemIdGenerator(),
    onNotificationFailure: (diagnostic) => {
      logger.error('persistence_notification_failed_after_commit', diagnostic)
    },
    unitOfWork: new IndexedDbPersistenceUnitOfWork(
      connectionManager,
      operationGate,
    ),
  })

export const createSavedTabsWriter = (
  runtime: Runtime,
  changePort?: PersistenceChangePort,
) =>
  restrictPersistenceUnitOfWork(
    createWriter(runtime, changePort),
    SAVED_TABS_WRITE_KEYS,
  )

export const createOrganizationWriter = (
  { connectionManager, operationGate }: Runtime,
  idGenerator: IdGeneratorPort,
) =>
  restrictPersistenceUnitOfWork(
    createPersistenceMutationCoordinator({
      changePort: createBroadcastChannelPersistenceChangeAdapter(),
      idGenerator,
      unitOfWork: new IndexedDbPersistenceUnitOfWork(
        connectionManager,
        operationGate,
      ),
    }),
    ['categories', 'collections', 'groups', 'memberships', 'urls'],
  )

export const createAiConversationPersistence = () => {
  const runtime = getPersistenceBootstrapRuntime()
  const reader = new IndexedDbPersistenceSnapshotReader(
    runtime.connectionManager,
    runtime.operationGate,
  )
  return {
    reader: {
      readConsistentSnapshot: async () => reader.readAiConversationSnapshot(),
    },
    unitOfWork: restrictPersistenceUnitOfWork(createWriter(runtime), [
      'conversations',
      'messages',
    ]),
  }
}

export const createAnalyticsViewsPersistence = () => {
  const runtime = getPersistenceBootstrapRuntime()
  const reader = new IndexedDbPersistenceSnapshotReader(
    runtime.connectionManager,
    runtime.operationGate,
  )
  return {
    reader: {
      readConsistentSnapshot: async () => reader.readAnalyticsViewsSnapshot(),
    },
    unitOfWork: restrictPersistenceUnitOfWork(createWriter(runtime), [
      'analyticsViews',
    ]),
  }
}
