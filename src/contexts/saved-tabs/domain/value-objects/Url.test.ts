import { describe, expect, it } from 'vitest'

import { SavedTabsDomainError } from '@/contexts/saved-tabs/domain/errors/SavedTabsDomainError'

import { createUrl, equalsUrl, urlToString } from './Url'

describe('Url 値オブジェクト', () => {
  it('正常な URL からは値オブジェクトを生成できる', () => {
    const url = createUrl('https://example.com/docs')
    expect(urlToString(url)).toBe('https://example.com/docs')
  })

  it('WHATWG URL が受理する空白を含めて原文の identity を保持する', () => {
    const source = '  https://EXAMPLE.com:443/a?b=1#c  '
    expect(urlToString(createUrl(source))).toBe(source)
  })

  it.each([null, undefined, 1, {}, ['https://example.com']])(
    'runtime の非文字列入力 %j を domain error として拒否する',
    (input) => {
      const error = collectThrownError(() =>
        Reflect.apply(createUrl, undefined, [input]),
      )

      expect(error).toBeInstanceOf(SavedTabsDomainError)
      expect(error).toMatchObject({ code: 'INVALID_URL' })
    },
  )

  it('空文字列は INVALID_URL で拒否する', () => {
    const error = collectThrownError(() => createUrl(''))
    expect(error).toBeInstanceOf(SavedTabsDomainError)
    expect((error as SavedTabsDomainError).code).toBe('INVALID_URL')
    // 診断文言も契約として固定する（入力値は含めない）。
    expect((error as SavedTabsDomainError).message).toBe(
      'URL は空文字列にできません',
    )
  })

  it('空白だけの文字列も INVALID_URL で拒否する', () => {
    expect(() => createUrl('   ')).toThrow(SavedTabsDomainError)
    expect(() => createUrl('   ')).toThrow('URL は空文字列にできません')
  })

  it('URL としてパースできない文字列は INVALID_URL で拒否する', () => {
    expect(() => createUrl('not-a-url')).toThrow(SavedTabsDomainError)
    expect(() => createUrl('not-a-url')).toThrow('URL の形式が不正です')
    const error = collectThrownError(() => createUrl('not-a-url'))
    expect((error as SavedTabsDomainError).code).toBe('INVALID_URL')
  })

  it('同じ URL は equalsUrl で true、異なる URL は false', () => {
    const a = createUrl('https://example.com/a')
    const b = createUrl('https://example.com/a')
    const c = createUrl('https://example.com/b')
    expect(equalsUrl(a, b)).toBe(true)
    expect(equalsUrl(a, c)).toBe(false)
  })
})

const collectThrownError = (operation: () => unknown): unknown => {
  try {
    operation()
  } catch (error) {
    return error
  }
  return undefined
}
