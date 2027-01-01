import { savedTabsHostlessDomainName } from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDefaultsDto'

/**
 * ドメイングループの表示名を UI 言語で返す。
 *
 * ドメインのない URL をまとめたグループだけを辞書名に置き換える (#1269)。
 */
export const resolveDomainDisplayName = (
  domain: string,
  t: (key: string) => string,
): string =>
  domain === savedTabsHostlessDomainName
    ? t('savedTabs.domain.hostless')
    : domain
