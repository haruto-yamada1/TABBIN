import { fireEvent } from '@testing-library/react'

/** 変換を確定する Enter を再現する。keydown は変換の終了より先に届く。 */
export const pressImeConfirmEnter = (input: HTMLElement) => {
  fireEvent.compositionStart(input)
  // userEvent は変換中のキー入力を再現できない。
  // eslint-disable-next-line testing-library/prefer-user-event
  fireEvent.keyDown(input, { isComposing: true, key: 'Enter', keyCode: 229 })
  fireEvent.compositionEnd(input)
}
