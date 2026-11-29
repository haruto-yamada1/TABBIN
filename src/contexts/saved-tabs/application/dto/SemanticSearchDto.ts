export type SemanticSearchScopeDto = Readonly<{
  mode: 'domain' | 'custom'
  scopeId: string
  favoritesOnly: boolean
  includeParentCategories: boolean
}>

export type SemanticSearchResultDto = Readonly<{
  id: string
  title: string
  url: string
}>

export type SemanticSearchScopeOptionDto = Readonly<{
  id: string
  label: string
}>
