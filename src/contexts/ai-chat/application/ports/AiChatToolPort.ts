import type {
  SavedTabsOrganizationCatalogDto,
  savedTabsOrganizationProposalSchema,
} from '@/contexts/saved-tabs/public-api'

/** Only the public validation and read contracts are available to the proposal tool. */
export type OrganizationToolPort = {
  readonly catalog: SavedTabsOrganizationCatalogDto
  readonly proposalSchema: typeof savedTabsOrganizationProposalSchema
}

/**
 * Tool 呼び出し開始の通知契約。
 * 実行中トレースを即時に表示するため、完了を待たずに呼ばれる。
 */
export type AiChatToolCallStart = {
  readonly input: unknown
  readonly toolCallId: string
  readonly toolName: string
}

/** Tool 呼び出し開始を受け取る callback。 */
export type AiChatToolCallStartHandler = (toolCall: AiChatToolCallStart) => void

/**
 * AI Chat Tool 群の不透明な集合。
 * 具体的な tool 定義 (AI SDK の tool()) は infrastructure が持ち、
 * application はこの型のまま Provider Port へ渡す。
 */
export type AiChatToolSet = Readonly<Record<string, unknown>>
