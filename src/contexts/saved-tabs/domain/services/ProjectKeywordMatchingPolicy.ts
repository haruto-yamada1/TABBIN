import type { PersistenceV2Collection } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'

export const includesKeyword = (
  target: string,
  keywords: readonly string[],
): boolean =>
  keywords.some((keyword) => {
    const normalized = keyword.trim().toLowerCase()
    return normalized.length > 0 && target.toLowerCase().includes(normalized)
  })

/** タイトル・URL・hostnameのいずれかのキーワードが一致するか判定する。 */
export const projectMatches = (
  collection: Pick<PersistenceV2Collection, 'definition'>,
  title: string,
  url: string,
  hostname: string,
): boolean => {
  if (collection.definition.type !== 'custom') {
    return false
  }
  const keywords = collection.definition.projectKeywords
  return (
    includesKeyword(title, keywords.titleKeywords) ||
    includesKeyword(url, keywords.urlKeywords) ||
    includesKeyword(hostname, keywords.domainKeywords)
  )
}
