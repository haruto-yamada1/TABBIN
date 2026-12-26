import { toSavedTabsDisplayTabGroupDto } from './mappers/SavedTabsPresentationMapper'
import { createGetCustomProjectOrderQuery } from './queries/GetCustomProjectOrderQuery'
import { createGetCustomProjectRawsQuery } from './queries/GetCustomProjectRawsQuery'
import { createGetCustomProjectsQuery } from './queries/GetCustomProjectsQuery'
import { createGetCustomProjectUndoSnapshotQuery } from './queries/GetCustomProjectUndoSnapshotQuery'
import { createGetSavedTabsPageDataQuery } from './queries/GetSavedTabsPageDataQuery'
import { createGetSavedTabsQuery } from './queries/GetSavedTabsQuery'
import type { SavedTabsQueryCapability } from './SavedTabsUseCases'
import type { SavedTabsUseCasesDeps } from './SavedTabsUseCasesDeps'
import { createBuildSavedTabsSnapshotUseCase } from './use-cases/BuildSavedTabsSnapshotUseCase'
import { createFindUrlRecordByUrlUseCase } from './use-cases/FindUrlRecordByUrlUseCase'
import {
  createGetProjectSearchUrlsUseCase,
  createGetProjectUrlsUseCase,
} from './use-cases/GetProjectUrlsUseCase'
import { createLoadTabGroupsWithUrlsUseCase } from './use-cases/LoadTabGroupsWithUrlsUseCase'
import { createLoadTabGroupUrlsUseCase } from './use-cases/LoadTabGroupUrlsUseCase'

export type SavedTabsQueryDeps = {
  readonly customProjectRepository: Pick<
    SavedTabsUseCasesDeps['customProjectRepository'],
    'findAll' | 'findOrder' | 'findAllRaw'
  >
  readonly parentCategoryRepository: Pick<
    SavedTabsUseCasesDeps['parentCategoryRepository'],
    'findAll'
  >
  readonly tabGroupRepository: Pick<
    SavedTabsUseCasesDeps['tabGroupRepository'],
    'findAll'
  >
  readonly urlRecordRepository: Pick<
    SavedTabsUseCasesDeps['urlRecordRepository'],
    'findAll' | 'findAllRaw'
  >
  readonly userSettingsRepository: Pick<
    SavedTabsUseCasesDeps['userSettingsRepository'],
    'findAll'
  >
  readonly savedTabsTabGroupReadPort?: SavedTabsUseCasesDeps['savedTabsTabGroupReadPort']
}

/** Query factory には読み取りポートだけを注入する。 */
export const createSavedTabsQueries = (
  deps: SavedTabsQueryDeps,
): SavedTabsQueryCapability => ({
  loadTabGroupsWithUrls: createLoadTabGroupsWithUrlsUseCase({
    urlRecordRepository: deps.urlRecordRepository,
  }),
  loadTabGroupUrls: createLoadTabGroupUrlsUseCase({
    urlRecordRepository: deps.urlRecordRepository,
  }),
  getSavedTabs: createGetSavedTabsQuery({
    tabGroupRepository: deps.tabGroupRepository,
  }),
  getSavedTabsPageData: createGetSavedTabsPageDataQuery({
    parentCategoryRepository: deps.parentCategoryRepository,
    tabGroupReadPort: deps.savedTabsTabGroupReadPort ?? {
      findAll: async () =>
        (await deps.tabGroupRepository.findAll()).map(
          toSavedTabsDisplayTabGroupDto,
        ),
    },
    userSettingsRepository: deps.userSettingsRepository,
  }),
  getCustomProjectRaws: createGetCustomProjectRawsQuery({
    customProjectRepository: deps.customProjectRepository,
  }),
  getCustomProjectUndoSnapshot: createGetCustomProjectUndoSnapshotQuery({
    customProjectRepository: deps.customProjectRepository,
    parentCategoryRepository: deps.parentCategoryRepository,
    tabGroupRepository: deps.tabGroupRepository,
    urlRecordRepository: deps.urlRecordRepository,
  }),
  getCustomProjectOrder: createGetCustomProjectOrderQuery({
    customProjectRepository: deps.customProjectRepository,
  }),
  getCustomProjects: createGetCustomProjectsQuery({
    customProjectRepository: deps.customProjectRepository,
  }),
  getProjectUrls: createGetProjectUrlsUseCase({
    customProjectRepository: deps.customProjectRepository,
    urlRecordRepository: deps.urlRecordRepository,
  }),
  getProjectSearchUrls: createGetProjectSearchUrlsUseCase(
    deps.urlRecordRepository,
  ),
  findUrlRecordByUrl: createFindUrlRecordByUrlUseCase({
    urlRecordRepository: deps.urlRecordRepository,
  }),
  buildSavedTabsSnapshot: createBuildSavedTabsSnapshotUseCase({
    customProjectRepository: deps.customProjectRepository,
    parentCategoryRepository: deps.parentCategoryRepository,
    tabGroupRepository: deps.tabGroupRepository,
    urlRecordRepository: deps.urlRecordRepository,
  }),
})
