import { existsSync } from 'node:fs'
import path from 'node:path'

import { defineConfig } from 'vitest/config'

// Pure boundary tests only. Keep the normal projects and coverage gates intact.
export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  test: {
    environment: 'node',
    isolate: true,
    include: [
      ...(existsSync(
        'src/contexts/saved-tabs/domain/services/normalizeAggregateRecords.ts',
      )
        ? [
            'src/contexts/saved-tabs/domain/services/normalizeAggregateRecords.property.test.ts',
            'src/contexts/saved-tabs/domain/services/normalizeCollectionMemberships.property.test.ts',
            'src/contexts/saved-tabs/infrastructure/composition/NativeSavedTabsPersistenceAdapters.test.ts',
          ]
        : []),
      'src/contexts/saved-tabs/domain/value-objects/Url.test.ts',
      'src/contexts/saved-tabs/domain/services/UrlIdentityPolicy.test.ts',
      'src/contexts/saved-tabs/domain/services/OpenedUrlRemovalPolicy.test.ts',
      'src/lib/background/capture-plan.test.ts',
      'src/contexts/saved-tabs/domain/entities/TabGroup.test.ts',
      'src/contexts/saved-tabs/domain/entities/CustomProject.test.ts',
      'src/contexts/saved-tabs/infrastructure/composition/IndexedDbSavedTabsSessionService.test.ts',
      'src/contexts/saved-tabs/infrastructure/composition/createNotifyingPersistenceV2UnitOfWork.test.ts',
      'src/lib/persistence/jsonValue.test.ts',
      'src/features/options/lib/import-export/v2/BackupV2Schema.test.ts',
    ],
  },
})
