import { describe, expect, it } from 'vitest'

import { isImeComposing } from './ime-composition'

const keyEvent = (isComposing: boolean, keyCode: number) =>
  // eslint-disable-next-line typescript/no-deprecated
  ({ keyCode, nativeEvent: { isComposing } }) as Parameters<
    typeof isImeComposing
  >[0]

describe('isImeComposing', () => {
  it.each([
    ['変換中の Enter', true, 229, true],
    ['keyCode が通常の値でも変換中の Enter', true, 13, true],
    ['isComposing が立たない IME の Enter', false, 229, true],
    ['変換していない Enter', false, 13, false],
  ])('%s を判定する', (_label, isComposing, keyCode, expected) => {
    expect(isImeComposing(keyEvent(isComposing, keyCode))).toBe(expected)
  })
})
