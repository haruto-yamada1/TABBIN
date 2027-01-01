import { describe, expect, it } from 'vitest'

import {
  filterItemsByExcludePatterns,
  isReopenableUrl,
  isSavableUrl,
  isUrlExcludedByPatterns,
  isValidUrl,
  normalizeUrlCandidate,
  toSafeSavedUrlHref,
  toSavableLinkUrl,
} from './url-filter'

const unsafeUrl = ['java', 'script:alert(1)'].join('')

describe('url-filter', () => {
  it('URL 候補を正規化し、不正値と空文字を除外する', () => {
    expect(normalizeUrlCandidate(' https://example.com/a ')).toBe(
      'https://example.com/a',
    )
    expect(normalizeUrlCandidate('   ')).toBeNull()
    expect(normalizeUrlCandidate(null)).toBeNull()
    expect(normalizeUrlCandidate(undefined)).toBeNull()
  })

  it('URL と除外パターンを判定する', () => {
    expect(isValidUrl('https://example.com/a')).toBe(true)
    expect(isValidUrl('not a url')).toBe(false)
    expect(isValidUrl(null)).toBe(false)

    expect(
      isUrlExcludedByPatterns('https://example.com/private', [
        '',
        ' private ',
        123 as unknown as string,
      ]),
    ).toBe(true)
    expect(isUrlExcludedByPatterns(undefined, ['example'])).toBe(false)
  })

  it('保存可能な URL だけを抽出する', () => {
    expect(isSavableUrl('https://example.com/a', [])).toBe(true)
    expect(isSavableUrl('file:///tmp/example.txt', [])).toBe(false)
    expect(isSavableUrl('about:blank', [])).toBe(false)
    expect(isSavableUrl('https://example.com/private', ['private'])).toBe(false)
    expect(isSavableUrl('   ', [])).toBe(false)
  })

  it('保存済みの記録は開き直せない URL でも除外パターンだけで絞り込む', () => {
    expect(
      filterItemsByExcludePatterns(
        [
          { id: 'valid', url: 'https://example.com/a' },
          { id: 'file', url: 'file:///tmp/example.txt' },
          { id: 'about', url: 'about:blank' },
          { id: 'excluded', url: 'https://example.com/private' },
          { id: 'missing' },
          { id: 'invalid', url: 'not a url' },
        ],
        ['private'],
      ),
    ).toStrictEqual([
      { id: 'valid', url: 'https://example.com/a' },
      { id: 'file', url: 'file:///tmp/example.txt' },
      { id: 'about', url: 'about:blank' },
    ])
  })

  it.each([
    'file:///tmp/example.txt',
    'file://server/share/example.txt',
    'data:text/html,example',
    'blob:https://example.com/0b0e7f0e-0000-4000-8000-000000000000',
    'view-source:https://example.com/',
    'about:blank',
    'mailto:user@example.com',
    'not a url',
    '',
    undefined,
  ])('開き直せない URL (%s) は保存対象にしない', (url) => {
    expect(isReopenableUrl(url)).toBe(false)
    expect(isSavableUrl(url, [])).toBe(false)
  })

  it('anchor navigation向けにはhttp/httpsだけを安全なhrefへ変換する', () => {
    expect(toSafeSavedUrlHref(' https://example.com/path ')).toBe(
      'https://example.com/path',
    )
    expect(toSafeSavedUrlHref('http://example.com')).toBe('http://example.com/')
    expect(toSafeSavedUrlHref(unsafeUrl)).toBeNull()
    expect(
      toSafeSavedUrlHref('data:text/html,<script>alert(1)</script>'),
    ).toBeNull()
    expect(toSafeSavedUrlHref('file:///tmp/example.txt')).toBeNull()
    expect(toSafeSavedUrlHref('not a url')).toBeNull()
    expect(toSafeSavedUrlHref(undefined)).toBeNull()
  })

  it('リンク保存はhttp/httpsかつ認証情報なしのURLだけを原文のまま許可する', () => {
    expect(toSavableLinkUrl(' https://example.com/path ', [])).toBe(
      'https://example.com/path',
    )
    expect(toSavableLinkUrl('http://example.com', [])).toBe(
      'http://example.com',
    )
    expect(toSavableLinkUrl(unsafeUrl, [])).toBeNull()
    expect(
      toSavableLinkUrl('data:text/html,<script>alert(1)</script>', []),
    ).toBeNull()
    expect(toSavableLinkUrl('file:///tmp/example.txt', [])).toBeNull()
    expect(
      toSavableLinkUrl('https://user:password@example.com/', []),
    ).toBeNull()
    expect(
      toSavableLinkUrl('https://example.com/private', ['private']),
    ).toBeNull()
    expect(toSavableLinkUrl('not a url', [])).toBeNull()
    expect(toSavableLinkUrl(undefined, [])).toBeNull()
  })
})
