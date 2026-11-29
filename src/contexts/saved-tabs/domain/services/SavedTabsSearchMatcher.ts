type SearchableUrl = {
  readonly title: string
  readonly url: string
}

/** Match a literal substring, with the same precedence for all fields. */
export const createSavedTabsSearchMatcher = (query: string) => {
  const normalized = query.trim().toLowerCase()
  if (!normalized) {
    return null
  }

  const matchesLabel = (value: string): boolean =>
    value.toLowerCase().includes(normalized)
  const matchesUrl = (url: SearchableUrl, category?: string): boolean =>
    matchesLabel(url.title) ||
    matchesLabel(url.url) ||
    (category !== undefined && matchesLabel(category))

  return { matchesLabel, matchesUrl }
}
