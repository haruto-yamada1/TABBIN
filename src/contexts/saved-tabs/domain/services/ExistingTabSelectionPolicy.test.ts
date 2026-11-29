import { describe, expect, it } from 'vitest'

import type { ExistingTabCandidate } from './ExistingTabSelectionPolicy'
import { selectExistingTabToFocus } from './ExistingTabSelectionPolicy'

const candidate = (
  overrides: Partial<ExistingTabCandidate> = {},
): ExistingTabCandidate => ({
  active: false,
  id: 1,
  isCurrentWindow: false,
  url: 'https://example.com/a',
  windowId: 10,
  ...overrides,
})

describe('selectExistingTabToFocus', () => {
  it('完全一致するタブがなければ null を返す', () => {
    expect(
      selectExistingTabToFocus(
        [candidate({ url: 'https://example.com/b' })],
        'https://example.com/a',
      ),
    ).toBeNull()
    expect(selectExistingTabToFocus([], 'https://example.com/a')).toBeNull()
  })

  it('fragment や query が異なる URL は一致とみなさない', () => {
    expect(
      selectExistingTabToFocus(
        [
          candidate({ id: 1, url: 'https://example.com/a#section' }),
          candidate({ id: 2, url: 'https://example.com/a?x=1' }),
        ],
        'https://example.com/a',
      ),
    ).toBeNull()
  })

  it('現在ウィンドウのタブを最優先する', () => {
    const selected = selectExistingTabToFocus(
      [
        candidate({ active: true, id: 1, lastAccessed: 900 }),
        candidate({ id: 2, isCurrentWindow: true, lastAccessed: 100 }),
      ],
      'https://example.com/a',
    )
    expect(selected?.id).toBe(2)
  })

  it('同じウィンドウ区分ではアクティブ、最近使用、ID 昇順の順に選ぶ', () => {
    const selected = selectExistingTabToFocus(
      [
        candidate({ id: 5, isCurrentWindow: true, lastAccessed: 500 }),
        candidate({
          active: true,
          id: 9,
          isCurrentWindow: true,
          lastAccessed: 100,
        }),
        candidate({
          active: true,
          id: 3,
          isCurrentWindow: true,
          lastAccessed: 100,
        }),
      ],
      'https://example.com/a',
    )
    expect(selected?.id).toBe(3)
  })

  it('無効な URL 文字列は一致なしとして扱う', () => {
    expect(selectExistingTabToFocus([candidate()], 'not a url')).toBeNull()
    expect(
      selectExistingTabToFocus(
        [candidate({ url: 'not a url' })],
        'https://example.com/a',
      ),
    ).toBeNull()
  })
})
