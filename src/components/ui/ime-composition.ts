import type { KeyboardEvent } from 'react'

const IME_PROCESSING_KEY_CODE = 229

/**
 * IME の変換操作に使われたキー入力かを判定する。
 * 変換を確定する Enter を、登録や送信の Enter と区別するために使う。
 * OS やブラウザにより isComposing が立たない場合があるため、keyCode も確認する。
 */
export const isImeComposing = ({
  // isComposing を補う判定で、代わりになる標準の API がない。
  // eslint-disable-next-line typescript/no-deprecated
  keyCode,
  nativeEvent,
}: Pick<KeyboardEvent, 'keyCode' | 'nativeEvent'>): boolean =>
  nativeEvent.isComposing || keyCode === IME_PROCESSING_KEY_CODE
