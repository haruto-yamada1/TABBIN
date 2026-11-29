export {
  normalizeEmbedding,
  rankExactFirst,
  rankLexicalCandidates,
  rankSemanticCandidates,
  reciprocalRankFusion,
} from '@/contexts/saved-tabs/public-api'

const DEFAULT_LIMIT = 10

export function measureRanking(
  ranked: readonly string[],
  relevant: readonly string[],
  limit = DEFAULT_LIMIT,
): { recall: number; ndcg: number; mrr: number } {
  const uniqueRanked = [...new Set(ranked)]
  const uniqueRelevant = [...new Set(relevant)]
  if (uniqueRelevant.length === 0) {
    return { recall: 0, ndcg: 0, mrr: 0 }
  }

  // Labels are ordered from most to least relevant. Use linear graded gain.
  const gain = new Map(
    uniqueRelevant.map((id, index) => [id, uniqueRelevant.length - index]),
  )
  const discountedGain = (id: string, index: number) =>
    (gain.get(id) ?? 0) / Math.log2(index + 2)
  const firstRelevant = uniqueRanked.findIndex((id) => gain.has(id))
  const top = uniqueRanked.slice(0, limit)
  const dcg = top.reduce((sum, id, index) => sum + discountedGain(id, index), 0)
  const idealDcg = uniqueRelevant
    .slice(0, limit)
    .reduce((sum, id, index) => sum + discountedGain(id, index), 0)

  return {
    recall: top.filter((id) => gain.has(id)).length / uniqueRelevant.length,
    ndcg: idealDcg === 0 ? 0 : dcg / idealDcg,
    mrr: firstRelevant < 0 ? 0 : 1 / (firstRelevant + 1),
  }
}
