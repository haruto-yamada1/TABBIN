import { createSavedTabsSearchMatcher } from '@/contexts/saved-tabs/application/services/SavedTabsSearchService'
import type { ProjectUrlEntry } from '@/contexts/saved-tabs/application/use-cases/GetProjectUrlsUseCase'
import type { SavedTabsCustomProjectDto as CustomProject } from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'

import { isDefaultUncategorizedProject } from './custom-project-display-name'

const mapMatchedUrlsToProject = (
  project: CustomProject,
  matchedUrls: ProjectUrlEntry[],
): CustomProject => {
  const matchedUrlIds = new Set(matchedUrls.map((url) => url.id))

  return {
    ...project,
    ...(project.memberships !== undefined
      ? {
          memberships: project.memberships.filter(({ urlId }) =>
            matchedUrlIds.has(urlId),
          ),
        }
      : {}),
    urls: matchedUrls.map((url) => ({
      ...(url.category !== undefined ? { category: url.category } : {}),
      ...(url.isFavorite !== undefined ? { isFavorite: url.isFavorite } : {}),
      id: url.id,
      ...(url.notes !== undefined ? { notes: url.notes } : {}),
      savedAt: url.savedAt,
      title: url.title,
      url: url.url,
    })),
  }
}

export const createCustomProjectSearch = (
  customProjects: CustomProject[],
  loadProjectUrls: (
    projects: CustomProject[],
  ) => Promise<ReadonlyMap<string, ProjectUrlEntry[]>>,
  defaultUncategorizedName?: string,
) => {
  let projectUrls: ReturnType<typeof loadProjectUrls> | undefined

  return async (
    searchQuery: string,
    signal?: AbortSignal,
  ): Promise<CustomProject[]> => {
    const matcher = createSavedTabsSearchMatcher(searchQuery)
    if (!matcher) {
      return customProjects
    }

    const matchesDefaultProjectName =
      defaultUncategorizedName !== undefined &&
      matcher.matchesLabel(defaultUncategorizedName)
    const nameMatches = new Set(
      customProjects.filter(
        (project) =>
          matcher.matchesLabel(project.name) ||
          (matchesDefaultProjectName && isDefaultUncategorizedProject(project)),
      ),
    )
    if (nameMatches.size === customProjects.length) {
      return customProjects
    }

    projectUrls ??= loadProjectUrls(customProjects).catch((error: unknown) => {
      projectUrls = undefined
      throw error
    })
    const urlsByProject = await projectUrls
    if (signal?.aborted) {
      return []
    }

    const matches: CustomProject[] = []
    for (const project of customProjects) {
      if (nameMatches.has(project)) {
        matches.push(project)
        continue
      }

      const urlsById = new Map<string, ProjectUrlEntry>()
      for (const item of urlsByProject.get(project.id) ?? []) {
        if (matcher.matchesUrl(item, item.category) && !urlsById.has(item.id)) {
          urlsById.set(item.id, item)
        }
      }
      if (urlsById.size > 0) {
        matches.push(mapMatchedUrlsToProject(project, [...urlsById.values()]))
      }
    }
    return matches
  }
}
