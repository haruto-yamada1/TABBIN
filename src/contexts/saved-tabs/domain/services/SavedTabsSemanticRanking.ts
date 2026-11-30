import { createSavedTabsSearchMatcher } from './SavedTabsSearchMatcher'

const DEFAULT_LIMIT = 10
const RRF_K = 60

type ScoredCandidate = { id: string; score: number }

type SemanticVector = { id: string; vector: Float32Array }

type SearchDocument = {
  readonly id: string
  readonly title: string
  readonly url: string
  readonly domain: string
  readonly memberships: readonly string[]
}

const EXACT_URL = 5
const EXACT_TITLE = 4
const EXACT_DOMAIN = 3
const TITLE_OR_URL_SUBSTRING = 2
const LABEL_SUBSTRING = 1

function compareCandidates(a: ScoredCandidate, b: ScoredCandidate): number {
  if (a.score !== b.score) {
    return b.score - a.score
  }
  if (a.id === b.id) {
    return 0
  }
  return a.id < b.id ? -1 : 1
}

export function normalizeEmbedding(
  values: readonly number[] | Float32Array,
): Float32Array | null {
  let scale = 0
  for (const value of values) {
    scale = Math.max(scale, Math.abs(value))
  }
  if (!Number.isFinite(scale) || scale === 0) {
    return null
  }

  // Scale before squaring to handle very large or small numbers from JSON.
  let sum = 0
  for (const value of values) {
    sum += (value / scale) ** 2
  }
  const norm = Math.sqrt(sum)
  return Float32Array.from(values, (value) => value / scale / norm)
}

function cosine(
  query: Float32Array,
  queryNorm: number,
  vector: Float32Array,
): number {
  let dotProduct = 0
  let squaredNorm = 0
  for (let index = 0; index < query.length; index++) {
    const value = vector[index] ?? 0
    dotProduct += (query[index] ?? 0) * value
    squaredNorm += value * value
  }
  return dotProduct / (queryNorm * Math.sqrt(squaredNorm))
}

function keepBestCandidate(
  top: ScoredCandidate[],
  candidate: ScoredCandidate,
  limit: number,
): void {
  const lowest = top.at(-1)
  if (
    top.length === limit &&
    lowest &&
    compareCandidates(candidate, lowest) >= 0
  ) {
    return
  }

  const duplicate = top.find((item) => item.id === candidate.id)
  if (duplicate) {
    if (compareCandidates(candidate, duplicate) >= 0) {
      return
    }
    top.splice(top.indexOf(duplicate), 1)
  }
  const insertion = top.findIndex(
    (item) => compareCandidates(candidate, item) < 0,
  )
  top.splice(insertion < 0 ? top.length : insertion, 0, candidate)
  if (top.length > limit) {
    top.pop()
  }
}

export function rankSemanticCandidates(
  query: Float32Array,
  candidates: Iterable<SemanticVector>,
  limit = DEFAULT_LIMIT,
): string[] {
  const queryNorm = Math.sqrt(
    query.reduce((squaredNorm, value) => squaredNorm + value * value, 0),
  )
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    !Number.isFinite(queryNorm) ||
    queryNorm === 0
  ) {
    return []
  }

  const top: ScoredCandidate[] = []
  for (const { id, vector } of candidates) {
    if (vector.length !== query.length) {
      continue
    }
    const score = cosine(query, queryNorm, vector)
    if (!Number.isFinite(score)) {
      continue
    }
    keepBestCandidate(top, { id, score }, limit)
  }
  return top.map(({ id }) => id)
}

function ordinaryMatchScore(
  document: SearchDocument,
  matcher: NonNullable<ReturnType<typeof createSavedTabsSearchMatcher>>,
  mode: 'domain' | 'custom',
): number {
  if (matcher.matchesUrl(document)) {
    return TITLE_OR_URL_SUBSTRING
  }
  const domainMatches =
    mode === 'domain' && matcher.matchesLabel(document.domain)
  return domainMatches || document.memberships.some(matcher.matchesLabel)
    ? LABEL_SUBSTRING
    : 0
}

function exactMatchScore(
  document: SearchDocument,
  query: string,
  normalizedQuery: string,
): number {
  if (document.url === query) {
    return EXACT_URL
  }
  if (document.title.toLowerCase() === normalizedQuery) {
    return EXACT_TITLE
  }
  return document.domain.toLowerCase() === normalizedQuery ? EXACT_DOMAIN : 0
}

export function rankLexicalCandidates(
  query: string,
  documents: readonly SearchDocument[],
  mode: 'domain' | 'custom' = 'domain',
): { ordinary: string[]; scored: string[]; exact: string[] } {
  const matcher = createSavedTabsSearchMatcher(query)
  if (!matcher) {
    return {
      ordinary: [...new Set(documents.map(({ id }) => id))],
      scored: [],
      exact: [],
    }
  }

  const trimmedQuery = query.trim()
  const normalizedQuery = trimmedQuery.toLowerCase()
  const ordinary = new Set<string>()
  const scores = new Map<string, number>()
  for (const document of documents) {
    const { id } = document
    const match = ordinaryMatchScore(document, matcher, mode)
    if (match > 0) {
      ordinary.add(id)
    }
    const score = Math.max(
      match,
      exactMatchScore(document, trimmedQuery, normalizedQuery),
    )
    if (score > (scores.get(id) ?? 0)) {
      scores.set(id, score)
    }
  }

  const scored = [...scores]
    .map(([id, score]) => ({ id, score }))
    .toSorted(compareCandidates)
  return {
    ordinary: [...ordinary],
    scored: scored.map(({ id }) => id),
    exact: scored
      .filter(({ score }) => score >= EXACT_DOMAIN)
      .map(({ id }) => id),
  }
}

export function reciprocalRankFusion(
  rankings: readonly (readonly string[])[],
  limit = DEFAULT_LIMIT,
): string[] {
  const scores = new Map<string, number>()
  for (const ranking of rankings) {
    let rank = 0
    for (const id of new Set(ranking)) {
      rank++
      scores.set(id, (scores.get(id) ?? 0) + 1 / (RRF_K + rank))
    }
  }
  return [...scores]
    .map(([id, score]) => ({ id, score }))
    .toSorted(compareCandidates)
    .slice(0, limit)
    .map(({ id }) => id)
}

export function rankExactFirst(
  exact: readonly string[],
  candidates: readonly string[],
  limit = DEFAULT_LIMIT,
): string[] {
  return [...new Set([...exact, ...candidates])].slice(0, limit)
}
