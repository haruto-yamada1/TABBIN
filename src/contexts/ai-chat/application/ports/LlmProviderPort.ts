import type {
  ToolCallLike,
  ToolResultLike,
} from '@/contexts/ai-chat/domain/toolTrace'

/** Provider へ渡すメッセージ部品。SDK 固有の part 形状は adapter が作る。 */
export type LlmProviderMessagePart =
  | { readonly text: string; readonly type: 'text' }
  | {
      readonly data: string
      readonly mediaType: string
      readonly type: 'file'
    }

/** Provider へ渡す会話メッセージ。 */
export type LlmProviderMessage = {
  readonly content: string | readonly LlmProviderMessagePart[]
  readonly role: 'assistant' | 'user'
}

/** Provider の1ステップ完了通知。streaming 表示の更新に使う。 */
export type LlmProviderStep = {
  readonly toolCalls?: readonly ToolCallLike[]
  readonly toolResults?: readonly ToolResultLike[]
}

/** Provider 生成の入力。tool 群は不透明な値として adapter だけが解釈する。 */
export type LlmGenerateRequest = {
  readonly instructions: string
  readonly maxSteps: number
  readonly messages: readonly LlmProviderMessage[]
  readonly model: string
  readonly onStep?: (step: LlmProviderStep) => void
  readonly signal?: AbortSignal
  readonly tools: Readonly<Record<string, unknown>>
}

/** Provider 生成の結果。 */
export type LlmGenerateResult = {
  readonly steps?: readonly LlmProviderStep[]
  readonly text: string
  readonly toolCalls?: readonly ToolCallLike[]
  readonly toolResults?: readonly ToolResultLike[]
}

/**
 * LLM Provider Port。
 * 実装は infrastructure の adapter に限定し、AI SDK / Ollama の型は
 * この境界の外へ漏らさない。失敗は AiChatProviderError で分類して投げる。
 */
export type LlmProviderPort = {
  readonly generate: (request: LlmGenerateRequest) => Promise<LlmGenerateResult>
}

/** 利用可能なモデル1件。 */
export type LlmModelOption = {
  readonly label: string
  readonly modifiedAt?: string
  readonly name: string
}

/** モデル一覧の取得 Port。接続失敗は AiChatProviderError で分類する。 */
export type LlmModelCatalogPort = {
  readonly listModels: () => Promise<LlmModelOption[]>
}
