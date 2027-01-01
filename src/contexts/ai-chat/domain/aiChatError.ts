/**
 * AI Chat の Error Contract。
 * Provider 由来の失敗を、表示層が扱える分類へ正規化するための契約。
 * - `forbidden`: Ollama が Origin を拒否した (403 Forbidden)
 * - `connection`: Ollama 未起動・未インストール等で接続できない
 * - `aborted`: 利用者または切断により中断された
 * - `unknown`: 上記へ分類できない
 */
export type AiChatErrorKind = 'aborted' | 'connection' | 'forbidden' | 'unknown'

const getErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** 403 Forbidden の接続拒否かどうかを判定する。 */
export const isForbiddenError = (error: unknown): boolean => {
  const message = getErrorMessage(error)
  return message.includes('403') && message.toLowerCase().includes('forbidden')
}

/**
 * fetch 失敗や接続拒否など、Ollama と通信できない失敗かどうかを判定する。
 * 応答の受信中に切れた場合の文言は Chrome が `network error`、Firefox が
 * `Error in input stream` になる。
 */
export const isConnectionError = (error: unknown): boolean => {
  const normalizedMessage = getErrorMessage(error).toLowerCase()

  return (
    normalizedMessage.includes('failed to fetch') ||
    normalizedMessage.includes('fetch failed') ||
    normalizedMessage.includes('econnrefused') ||
    normalizedMessage.includes('network error') ||
    normalizedMessage.includes('error in input stream')
  )
}

/** AbortSignal による中断かどうかを判定する。 */
export const isAbortError = (error: unknown): boolean => {
  if (typeof error === 'object' && error !== null) {
    const name: unknown = Reflect.get(error, 'name')
    if (name === 'AbortError') {
      return true
    }
  }
  return getErrorMessage(error).toLowerCase().includes('aborted')
}

/** Provider の失敗を Error Contract の分類へ変換する。中断を最優先する。 */
export const classifyAiChatError = (error: unknown): AiChatErrorKind => {
  if (isAbortError(error)) {
    return 'aborted'
  }
  if (isForbiddenError(error)) {
    return 'forbidden'
  }
  if (isConnectionError(error)) {
    return 'connection'
  }
  return 'unknown'
}

/** 分類済み AI Chat エラー。adapter は生の SDK エラーをこの形で投げる。 */
export class AiChatProviderError extends Error {
  override readonly cause: unknown
  readonly kind: AiChatErrorKind

  constructor(kind: AiChatErrorKind, cause: unknown) {
    super(cause instanceof Error ? cause.message : 'AI provider request failed')
    this.name = 'AiChatProviderError'
    this.kind = kind
    this.cause = cause
  }
}
