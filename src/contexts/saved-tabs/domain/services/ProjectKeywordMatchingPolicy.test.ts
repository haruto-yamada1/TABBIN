import { describe, expect, it } from 'vitest'

import { projectMatches } from './ProjectKeywordMatchingPolicy'

describe('projectMatches', () => {
  const collection = {
    definition: {
      type: 'custom' as const,
      projectKeywords: {
        titleKeywords: ['  DOCS  ', ' '],
        urlKeywords: ['/guide'],
        domainKeywords: ['example.test'],
      },
    },
  }

  it.each([
    ['Docs page', 'https://other.test/', 'other.test', true],
    ['News', 'https://other.test/guide', 'other.test', true],
    ['News', 'https://example.test/', 'example.test', true],
    ['News', 'https://other.test/', 'other.test', false],
  ])(
    'matches title, URL or hostname: %s %s %s',
    (title, url, hostname, expected) => {
      expect(projectMatches(collection, title, url, hostname)).toBe(expected)
    },
  )

  it('does not classify non-custom collections', () => {
    expect(
      projectMatches(
        { definition: { type: 'domain', domain: 'example.test' } },
        'Docs',
        'https://example.test/',
        'example.test',
      ),
    ).toBe(false)
  })
})
