/**
 * Tool 実行トレースの最小構造。
 * AI SDK の part 型には依存せず、表示と集計に必要な値だけを持つ。
 */
export type AiChatToolTraceLike = {
  errorText?: string | undefined
  input: unknown
  output?: unknown
  state: 'input-available' | 'output-available'
  title: string
  toolCallId: string
  toolName: string
  type: 'dynamic-tool'
}

/** Provider の tool 呼び出し1件。SDK の step 形状から境界で変換する。 */
export type ToolCallLike = {
  input: unknown
  toolCallId: string
  toolName: string
}

/** Provider の tool 結果1件。 */
export type ToolResultLike = {
  output?: unknown
  toolCallId: string
}

/** Provider の生成結果からトレース復元に必要な部分。 */
export type ToolExecutionResultLike = {
  steps?:
    | readonly {
        toolCalls?: readonly ToolCallLike[] | undefined
        toolResults?: readonly ToolResultLike[] | undefined
      }[]
    | undefined
  toolCalls?: readonly ToolCallLike[] | undefined
  toolResults?: readonly ToolResultLike[] | undefined
}

const getAllToolCalls = (result: ToolExecutionResultLike): ToolCallLike[] => {
  const mergedToolCalls = [
    ...(result.steps ?? []).flatMap((step) => step.toolCalls ?? []),
    ...(result.toolCalls ?? []),
  ]
  const seen = new Set<string>()

  return mergedToolCalls.filter((toolCall) => {
    if (seen.has(toolCall.toolCallId)) {
      return false
    }

    seen.add(toolCall.toolCallId)
    return true
  })
}

const getAllToolResults = (
  result: ToolExecutionResultLike,
): ToolResultLike[] => {
  const mergedToolResults = [
    ...(result.steps ?? []).flatMap((step) => step.toolResults ?? []),
    ...(result.toolResults ?? []),
  ]
  const seen = new Set<string>()

  return mergedToolResults.filter((toolResult) => {
    if (seen.has(toolResult.toolCallId)) {
      return false
    }

    seen.add(toolResult.toolCallId)
    return true
  })
}

/** tool 呼び出しと結果を対応付け、表示用トレースへ変換する。 */
export const createToolTracesFromParts = ({
  resolveToolTitle,
  toolCalls,
  toolResults,
}: {
  resolveToolTitle: (toolName: string) => string
  toolCalls?: readonly ToolCallLike[] | undefined
  toolResults?: readonly ToolResultLike[] | undefined
}): AiChatToolTraceLike[] => {
  const safeToolCalls = toolCalls ?? []
  const safeToolResults = toolResults ?? []
  const toolResultsById = new Map(
    safeToolResults.map((toolResult) => [toolResult.toolCallId, toolResult]),
  )

  return safeToolCalls.map((toolCall) => {
    const toolResult = toolResultsById.get(toolCall.toolCallId)

    return {
      errorText: undefined,
      input: toolCall.input,
      output: toolResult?.output,
      state: toolResult ? 'output-available' : 'input-available',
      title: resolveToolTitle(toolCall.toolName),
      toolCallId: toolCall.toolCallId,
      toolName: toolCall.toolName,
      type: 'dynamic-tool',
    }
  })
}

/** 生成結果全体からトレースを復元する。step と直下の重複は除く。 */
export const createToolTraces = (
  result: ToolExecutionResultLike,
  resolveToolTitle: (toolName: string) => string,
): AiChatToolTraceLike[] =>
  createToolTracesFromParts({
    resolveToolTitle,
    toolCalls: getAllToolCalls(result),
    toolResults: getAllToolResults(result),
  })

/** 既存トレースへ新しいトレースを toolCallId 単位でマージする。 */
export const mergeToolTraces = (
  currentToolTraces: AiChatToolTraceLike[],
  nextToolTraces: AiChatToolTraceLike[],
): AiChatToolTraceLike[] => {
  const mergedToolTraces = [...currentToolTraces]
  const indexByToolCallId = new Map(
    mergedToolTraces.map((toolTrace, index) => [toolTrace.toolCallId, index]),
  )

  for (const nextToolTrace of nextToolTraces) {
    const existingIndex = indexByToolCallId.get(nextToolTrace.toolCallId) ?? -1

    if (existingIndex === -1) {
      indexByToolCallId.set(nextToolTrace.toolCallId, mergedToolTraces.length)
      mergedToolTraces.push(nextToolTrace)
      continue
    }

    mergedToolTraces[existingIndex] = nextToolTrace
  }

  return mergedToolTraces
}
