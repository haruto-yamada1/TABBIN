import { describe, expect, it } from 'vitest'

import { savedTabsHostlessDomainName } from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDefaultsDto'

import { resolveDomainDisplayName } from './domain-display-name'

const t = (key: string) =>
  key === 'savedTabs.domain.hostless' ? 'No domain' : key

describe('resolveDomainDisplayName', () => {
  it('ドメインのないグループは辞書名を返す', () => {
    expect(resolveDomainDisplayName(savedTabsHostlessDomainName, t)).toBe(
      'No domain',
    )
  })

  it('通常のドメインは保存名をそのまま返す', () => {
    expect(resolveDomainDisplayName('example.com', t)).toBe('example.com')
  })
})
