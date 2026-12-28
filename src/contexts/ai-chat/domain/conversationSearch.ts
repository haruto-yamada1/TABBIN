/** 検索に必要な情報だけを保持し、SDKやUIのメッセージ型に依存しない。 */
type SearchMessage = {
  readonly content: string
  readonly id: string
  readonly role: 'user' | 'assistant'
}

const EXCERPT_CONTEXT_LENGTH = 40
const MAX_EXCERPTS_PER_CONVERSATION = 3
const COMBINING_MARK_PATTERN = /[\u0300-\u036F\u3099\u309A\uFF9E\uFF9F]/u
const WHITESPACE_PATTERN = /\s/u

type AiChatHistorySearchSource = {
  id: string
  messages: readonly SearchMessage[]
  title: string
  updatedAt: number
}

type AiChatHistorySearchSegment = {
  isMatch: boolean
  offset: number
  text: string
}

type AiChatHistorySearchExcerpt = {
  messageId: string
  role: SearchMessage['role']
  segments: AiChatHistorySearchSegment[]
}

type AiChatHistorySearchResult = {
  conversationId: string
  excerpts: AiChatHistorySearchExcerpt[]
  matchedMessageCount: number
  title: string
  titleMatch: boolean
  updatedAt: number
}

type NormalizedText = {
  spans: { end: number; start: number }[]
  text: string
}

const normalizeSearchText = (value: string): NormalizedText => {
  // 文字と元の範囲は常に組で保持し、並行配列の index ずれを型で防ぐ。
  const rawCharacters: { character: string; end: number; start: number }[] = []
  let segment = ''
  let segmentStart = 0
  let offset = 0

  const flushSegment = () => {
    if (segment.length === 0) {
      return
    }

    const normalizedSegment = segment.normalize('NFKC').toLowerCase()
    for (const character of normalizedSegment) {
      rawCharacters.push({
        character,
        end: segmentStart + segment.length,
        start: segmentStart,
      })
    }
    segment = ''
  }

  for (const character of value) {
    if (segment.length > 0 && COMBINING_MARK_PATTERN.test(character)) {
      segment += character
    } else {
      flushSegment()
      segment = character
      segmentStart = offset
    }
    offset += character.length
  }
  flushSegment()

  const characters: string[] = []
  const spans: { end: number; start: number }[] = []
  let previousWasWhitespace = false

  const pushCodeUnits = (character: string, start: number, end: number) => {
    for (const unit of character.split('')) {
      characters.push(unit)
      spans.push({ end, start })
    }
  }

  for (const raw of rawCharacters) {
    if (WHITESPACE_PATTERN.test(raw.character)) {
      if (previousWasWhitespace) {
        continue
      }
      pushCodeUnits(' ', raw.start, raw.end)
      previousWasWhitespace = true
    } else {
      pushCodeUnits(raw.character, raw.start, raw.end)
      previousWasWhitespace = false
    }
  }

  return {
    spans,
    text: characters.join(''),
  }
}

const normalizeSearchQuery = (query: string): string =>
  normalizeSearchText(query).text.trim()

const isConversationSearchActive = (query: string): boolean =>
  normalizeSearchQuery(query).length > 0

const createExcerpt = ({
  matchIndex,
  matchLength,
  message,
  normalizedContent,
}: {
  matchIndex: number
  matchLength: number
  message: SearchMessage
  normalizedContent: NormalizedText
}): AiChatHistorySearchExcerpt => {
  // spans は text の各 code unit と 1:1 で、開始・終了は単調なため、
  // 一致範囲の先頭 start と末尾 end は min / max と一致する。
  const matchSpans = normalizedContent.spans.slice(
    matchIndex,
    matchIndex + matchLength,
  )
  const matchStart = matchSpans.reduce(
    (min, span) => Math.min(min, span.start),
    Number.POSITIVE_INFINITY,
  )
  const matchEnd = Math.max(
    matchStart + 1,
    matchSpans.reduce((max, span) => Math.max(max, span.end), 0),
  )
  const excerptStart = Math.max(0, matchStart - EXCERPT_CONTEXT_LENGTH)
  const excerptEnd = Math.min(
    message.content.length,
    matchEnd + EXCERPT_CONTEXT_LENGTH,
  )
  const segments: AiChatHistorySearchSegment[] = []

  if (excerptStart > 0) {
    segments.push({ isMatch: false, offset: 0, text: '…' })
  }

  const before = message.content.slice(excerptStart, matchStart)
  if (before.length > 0) {
    segments.push({ isMatch: false, offset: excerptStart, text: before })
  }

  segments.push({
    isMatch: true,
    offset: matchStart,
    text: message.content.slice(matchStart, matchEnd),
  })

  const after = message.content.slice(matchEnd, excerptEnd)
  if (after.length > 0) {
    segments.push({ isMatch: false, offset: matchEnd, text: after })
  }

  if (excerptEnd < message.content.length) {
    segments.push({ isMatch: false, offset: excerptEnd, text: '…' })
  }

  return {
    messageId: message.id,
    role: message.role,
    segments,
  }
}

const searchConversations = (
  conversations: readonly AiChatHistorySearchSource[],
  query: string,
): AiChatHistorySearchResult[] => {
  const normalizedQuery = normalizeSearchQuery(query)
  if (normalizedQuery.length === 0) {
    return []
  }

  const results: AiChatHistorySearchResult[] = []

  for (const conversation of conversations) {
    const titleMatch = normalizeSearchText(conversation.title).text.includes(
      normalizedQuery,
    )
    const excerpts: AiChatHistorySearchExcerpt[] = []
    let matchedMessageCount = 0

    for (const message of conversation.messages) {
      const normalizedContent = normalizeSearchText(message.content)
      const matchIndex = normalizedContent.text.indexOf(normalizedQuery)

      if (matchIndex === -1) {
        continue
      }

      matchedMessageCount += 1
      if (excerpts.length < MAX_EXCERPTS_PER_CONVERSATION) {
        excerpts.push(
          createExcerpt({
            matchIndex,
            matchLength: normalizedQuery.length,
            message,
            normalizedContent,
          }),
        )
      }
    }

    if (!titleMatch && matchedMessageCount === 0) {
      continue
    }

    results.push({
      conversationId: conversation.id,
      excerpts,
      matchedMessageCount,
      title: conversation.title,
      titleMatch,
      updatedAt: conversation.updatedAt,
    })
  }

  return results.toSorted((left, right) => {
    if (left.titleMatch !== right.titleMatch) {
      return left.titleMatch ? -1 : 1
    }

    if (right.updatedAt !== left.updatedAt) {
      return right.updatedAt - left.updatedAt
    }

    return right.conversationId.localeCompare(left.conversationId)
  })
}

export { isConversationSearchActive, searchConversations }
export type {
  AiChatHistorySearchExcerpt,
  AiChatHistorySearchResult,
  AiChatHistorySearchSegment,
  AiChatHistorySearchSource,
}
