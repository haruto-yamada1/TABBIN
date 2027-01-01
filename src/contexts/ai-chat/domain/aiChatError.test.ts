import { describe, expect, it } from 'vitest'

import {
  AiChatProviderError,
  classifyAiChatError,
  isAbortError,
  isConnectionError,
  isForbiddenError,
} from '@/contexts/ai-chat/domain/aiChatError'

describe('aiChatError', () => {
  it('forbidden / connection / abort / unknown へ分類する', () => {
    expect(classifyAiChatError(new Error('403 Forbidden'))).toBe('forbidden')
    expect(classifyAiChatError(new TypeError('Failed to fetch'))).toBe(
      'connection',
    )
    expect(classifyAiChatError(new Error('fetch failed'))).toBe('connection')
    expect(classifyAiChatError(new Error('connect ECONNREFUSED'))).toBe(
      'connection',
    )
    // 応答の受信中に切れた場合の Chrome / Firefox の文言
    expect(classifyAiChatError(new TypeError('network error'))).toBe(
      'connection',
    )
    expect(classifyAiChatError(new TypeError('Error in input stream'))).toBe(
      'connection',
    )
    const abort = new Error('stop')
    abort.name = 'AbortError'
    expect(classifyAiChatError(abort)).toBe('aborted')
    expect(classifyAiChatError(new Error('Request aborted'))).toBe('aborted')
    expect(classifyAiChatError(new Error('something else'))).toBe('unknown')
    expect(classifyAiChatError('403 Forbidden')).toBe('forbidden')
  })

  it('個別判定と ProviderError の保持する情報を確認する', () => {
    expect(isForbiddenError(new Error('403'))).toBe(false)
    expect(isConnectionError(new Error('nope'))).toBe(false)
    expect(isAbortError(null)).toBe(false)
    expect(isAbortError({ name: 'AbortError' })).toBe(true)

    const cause = new Error('root cause')
    const error = new AiChatProviderError('connection', cause)
    expect(error.kind).toBe('connection')
    expect(error.cause).toBe(cause)
    expect(error.message).toBe('root cause')
    expect(new AiChatProviderError('unknown', 'raw').message).toBe(
      'AI provider request failed',
    )
  })
})
