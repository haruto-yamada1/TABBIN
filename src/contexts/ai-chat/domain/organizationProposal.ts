import type { SavedUrlRecord } from '@/contexts/ai-chat/domain/savedUrlQuery'
// The proposal validator only needs the catalog identifiers and names.
// The write model and the parsing schema stay with Saved Tabs.
type OrganizationCatalog = {
  readonly projects: readonly {
    readonly id: string
    readonly name: string
    readonly categories: readonly { readonly id: string }[]
  }[]
  readonly memberships: readonly {
    readonly projectId: string
    readonly urlId: string
  }[]
}

type OrganizationProposal =
  | { readonly kind: 'create_project'; readonly name: string }
  | { readonly kind: 'delete_urls'; readonly urlIds: readonly string[] }
  | {
      readonly kind: 'move_urls'
      readonly sourceProjectId: string
      readonly targetProjectId: string
      readonly urlIds: readonly string[]
    }
  | {
      readonly kind: 'set_category'
      readonly categoryId: string | null
      readonly projectId: string
      readonly urlIds: readonly string[]
    }

/**
 * 整理提案の権限・整合性検証。
 * 提案はこの検証を通っても即時には何も変更しない (preview 専用)。
 * 未知の URL / project / category、同一 project 間移動、重複所属を拒否する。
 */
export const validateOrganizationProposal = (
  proposal: OrganizationProposal,
  records: readonly SavedUrlRecord[],
  catalog: OrganizationCatalog,
): void => {
  if (proposal.kind === 'create_project') {
    const name = proposal.name.toLowerCase()
    if (
      catalog.projects.some(
        (project) => project.name.trim().toLowerCase() === name,
      )
    ) {
      throw new Error('A project with this name already exists')
    }
    return
  }

  const knownUrlIds = new Set(records.map((record) => record.id))
  const selectedUrlIds = new Set(proposal.urlIds)
  if (proposal.urlIds.some((urlId) => !knownUrlIds.has(urlId))) {
    throw new Error('The proposal contains an unknown saved URL ID')
  }
  if (proposal.kind === 'delete_urls') {
    return
  }

  const projectId =
    proposal.kind === 'move_urls'
      ? proposal.sourceProjectId
      : proposal.projectId
  const project = catalog.projects.find((item) => item.id === projectId)
  if (!project) {
    throw new Error('The proposal contains an unknown project ID')
  }

  if (proposal.kind === 'move_urls') {
    if (proposal.sourceProjectId === proposal.targetProjectId) {
      throw new Error('The source and target project must be different')
    }
    if (
      !catalog.projects.some((item) => item.id === proposal.targetProjectId)
    ) {
      throw new Error('The proposal contains an unknown target project ID')
    }
    if (
      catalog.memberships.some(
        (membership) =>
          membership.projectId === proposal.targetProjectId &&
          selectedUrlIds.has(membership.urlId),
      )
    ) {
      throw new Error('The target project already contains a selected URL')
    }
  } else if (
    proposal.categoryId !== null &&
    !project.categories.some((category) => category.id === proposal.categoryId)
  ) {
    throw new Error('The category does not belong to the selected project')
  }

  const memberUrlIds = new Set(
    catalog.memberships
      .filter((membership) => membership.projectId === projectId)
      .map((membership) => membership.urlId),
  )
  if (proposal.urlIds.some((urlId) => !memberUrlIds.has(urlId))) {
    throw new Error('The saved URL does not belong to the selected project')
  }
}
