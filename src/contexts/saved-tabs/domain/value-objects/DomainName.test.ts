import { assert, describe, expect, it } from 'vitest'

import { SavedTabsDomainError } from '@/contexts/saved-tabs/domain/errors/SavedTabsDomainError'
import { isSavableUrl } from '@/lib/url-filter'
import { toHostname } from '@/utils/domain-normalize'

import {
  createDomainName,
  domainNameToString,
  equalsDomainName,
  HOSTLESS_DOMAIN_NAME,
  normalizeDomainString,
  tryCreateDomainName,
} from './DomainName'

describe('DomainName 値オブジェクト', () => {
  it('正常なホスト名は小文字に正規化して保持する', () => {
    const domain = createDomainName('Example.COM')
    expect(domainNameToString(domain)).toBe('example.com')
  })

  it('前後の空白は trim する', () => {
    const domain = createDomainName('  example.com  ')
    expect(domainNameToString(domain)).toBe('example.com')
  })

  it('空文字列は INVALID_DOMAIN_NAME で拒否する', () => {
    expect(() => createDomainName('')).toThrow(SavedTabsDomainError)
  })

  it('スキーム付き文字列は拒否する', () => {
    expect(() => createDomainName('https://example.com')).toThrow(
      SavedTabsDomainError,
    )
  })

  it('同じドメイン名は equalsDomainName で true', () => {
    expect(
      equalsDomainName(createDomainName('a.com'), createDomainName('A.com')),
    ).toBe(true)
  })
})

describe('normalizeDomainString', () => {
  it('スキームが無い場合は入力をそのまま返す', () => {
    expect(normalizeDomainString('example.com')).toBe('example.com')
  })

  it('https スキーム付き文字列から hostname を取り出す', () => {
    expect(normalizeDomainString('https://example.com')).toBe('example.com')
  })

  it('http スキーム付き文字列から hostname を取り出す', () => {
    expect(normalizeDomainString('http://example.com/path')).toBe('example.com')
  })

  it('パース失敗時は入力をそのまま返す', () => {
    expect(normalizeDomainString('://invalid')).toBe('://invalid')
  })

  it('normalizeDomainString 経由なら createDomainName は例外を投げない', () => {
    expect(() =>
      createDomainName(normalizeDomainString('https://example.com')),
    ).not.toThrow()
  })
})

describe('tryCreateDomainName', () => {
  it('有効な hostname は DomainName を返す', () => {
    const domain = tryCreateDomainName('example.com')
    assert(domain !== null)
    expect(domainNameToString(domain)).toBe('example.com')
  })

  it('スキーム付き文字列は正規化して DomainName を返す', () => {
    const domain = tryCreateDomainName('https://Example.COM')
    assert(domain !== null)
    expect(domainNameToString(domain)).toBe('example.com')
  })

  it('host-less スキーム (https://) は null を返す (カテゴリ全体の読み込み失敗を防ぐ)', () => {
    expect(tryCreateDomainName('https://')).toBeNull()
  })

  it('パース失敗形 (://invalid) は null を返す', () => {
    expect(tryCreateDomainName('://invalid')).toBeNull()
  })

  it('空白のみは null を返す', () => {
    expect(tryCreateDomainName('   ')).toBeNull()
  })

  it('空文字列は null を返す', () => {
    expect(tryCreateDomainName('')).toBeNull()
  })

  it('https:///path は hostname (path) を取り出して DomainName を返す', () => {
    // Node の URL は `https:///path` を host=path と解釈するため、
    // 有効な hostname が取れれば DomainName 化する (空でなければ許容)。
    const domain = tryCreateDomainName('https:///path')
    assert(domain !== null)
    expect(domainNameToString(domain)).toBe('path')
  })
})

// 保存側の条件が緩むと、読み込み側が一覧全体を拒否する (#1269)。
describe('保存できる URL と DomainName の整合', () => {
  it.each([
    'https://example.com/a',
    'http://localhost:3000/',
    'http://127.0.0.1/',
    'http://[::1]/',
    'https://日本語.example/',
    'chrome://settings/',
  ])('保存できる URL (%s) のドメイン名を受け付ける', (url) => {
    expect(isSavableUrl(url, [])).toBe(true)
    expect(() => createDomainName(toHostname(url))).not.toThrow()
  })

  it('ドメインなしの代替名は受け付けるが、実在する host にはならない', () => {
    expect(domainNameToString(createDomainName(HOSTLESS_DOMAIN_NAME))).toBe(
      HOSTLESS_DOMAIN_NAME,
    )
    expect(toHostname(`https://${HOSTLESS_DOMAIN_NAME}/`)).toBe('')
    expect(toHostname(`custom://${HOSTLESS_DOMAIN_NAME}/`)).toBe('')
  })
})
