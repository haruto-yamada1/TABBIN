export type AiConversationHistoryData = {
  readonly activeConversationId: unknown
  readonly conversations: readonly unknown[]
}

export type AiConversationHistoryDataPlane = {
  readonly read: () => Promise<AiConversationHistoryData>
  readonly replace: (data: AiConversationHistoryData) => Promise<void>
}

export type AiConversationHistoryStorage = {
  readonly get: (
    keys: string | readonly string[],
  ) => Promise<Record<string, unknown>>
  readonly set: (values: Record<string, unknown>) => Promise<void>
}

