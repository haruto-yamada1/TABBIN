import { describe, expect, it } from 'vitest'

import {
  measureRanking,
  normalizeEmbedding,
  rankExactFirst,
  rankLexicalCandidates,
  rankSemanticCandidates,
  reciprocalRankFusion,
} from './ranking'

describe('semantic search benchmark ranking', () => {
  it('normalizes finite vectors and rejects empty, zero, and invalid input', () => {
    expect(normalizeEmbedding([3, 4])).toEqual(new Float32Array([0.6, 0.8]))
    expect(normalizeEmbedding([Number.MAX_VALUE, 0])).toEqual(
      new Float32Array([1, 0]),
    )
    expect(normalizeEmbedding([])).toBeNull()
    expect(normalizeEmbedding([0, 0])).toBeNull()
    expect(normalizeEmbedding([1, Number.NaN])).toBeNull()
    expect(normalizeEmbedding([1, Number.POSITIVE_INFINITY])).toBeNull()
  })

  it('scans cosine top-K with consistent ties, duplicate IDs and invalid dimensions', () => {
    const candidates = [
      { id: 'b', vector: new Float32Array([2, 0]) },
      { id: 'c', vector: new Float32Array([1, 1]) },
      { id: 'a', vector: new Float32Array([-1, 0]) },
      { id: 'different-dimension', vector: new Float32Array([1]) },
      { id: 'zero', vector: new Float32Array([0, 0]) },
      { id: 'invalid', vector: new Float32Array([Number.NaN, 0]) },
      { id: 'a', vector: new Float32Array([3, 0]) },
      { id: 'b', vector: new Float32Array([0, 1]) },
    ]

    expect(
      rankSemanticCandidates(new Float32Array([5, 0]), candidates, 2),
    ).toEqual(['a', 'b'])
    expect(
      rankSemanticCandidates(new Float32Array([5, 0]), candidates, 10),
    ).toEqual(['a', 'b', 'c'])
    expect(
      rankSemanticCandidates(new Float32Array([0, 0]), candidates),
    ).toEqual([])
    expect(
      rankSemanticCandidates(new Float32Array([1, 0]), candidates, 0),
    ).toEqual([])
  })

  it('keeps ordinary result order and separates explicit lexical relevance', () => {
    const documents = [
      {
        id: 'b',
        title: 'キャッシュ設定',
        url: 'https://cache.example/article',
        domain: 'cache.example',
        memberships: ['速度'],
      },
      {
        id: 'c',
        title: 'キャッシュ',
        url: 'https://performance.example/guide',
        domain: 'performance.example',
        memberships: [],
      },
      {
        id: 'a',
        title: 'ウェブ高速化',
        url: 'https://performance.example/settings',
        domain: 'performance.example',
        memberships: ['キャッシュ'],
      },
    ]

    expect(
      rankLexicalCandidates('  キャッシュ  ', documents, 'custom'),
    ).toEqual({
      ordinary: ['b', 'c', 'a'],
      scored: ['c', 'b', 'a'],
      exact: ['c'],
    })
    expect(rankLexicalCandidates('cache.example', documents, 'domain')).toEqual(
      {
        ordinary: ['b'],
        scored: ['b'],
        exact: ['b'],
      },
    )
    expect(
      rankLexicalCandidates('https://performance.example/guide', documents),
    ).toEqual({ ordinary: ['c'], scored: ['c'], exact: ['c'] })
    expect(
      rankLexicalCandidates('  ', [...documents, ...documents.slice(0, 1)]),
    ).toEqual({
      ordinary: ['b', 'c', 'a'],
      scored: [],
      exact: [],
    })
  })

  it('prioritizes the exact stored URL when another record title equals it', () => {
    const text = 'https://docs.example/article?key=synthetic#section'
    const documents = [
      {
        id: 'a',
        title: text,
        url: 'https://docs.example/copy',
        domain: 'docs.example',
        memberships: [],
      },
      {
        id: 'z',
        title: 'Release notes',
        url: text,
        domain: 'docs.example',
        memberships: [],
      },
    ]

    expect(rankLexicalCandidates(text, documents)).toEqual({
      ordinary: ['a', 'z'],
      scored: ['z', 'a'],
      exact: ['z', 'a'],
    })
  })

  it('gives semantic rank to an exact Custom hostname without changing ordinary matching', () => {
    const domains = [
      {
        id: 'coffee',
        domain: 'xn--53h.example',
        url: 'https://☕.example/',
        title: 'Coffee',
        memberships: ['Reading'],
      },
    ]

    expect(rankLexicalCandidates('xn--53h.example', domains, 'custom')).toEqual(
      {
        ordinary: [],
        scored: ['coffee'],
        exact: ['coffee'],
      },
    )
    expect(rankLexicalCandidates('xn--53h', domains, 'custom')).toEqual({
      ordinary: [],
      scored: [],
      exact: [],
    })
  })

  it.each([
    ['https://docs.example/Guide', 'https://docs.example/guide'],
    [
      'https://docs.example/guide?section=A',
      'https://docs.example/guide?section=a',
    ],
  ])(
    'prefers the case-exact URL %s over its ordinary match',
    (url, otherUrl) => {
      const matching = {
        domain: 'docs.example',
        title: 'Guide',
        memberships: [],
      }
      const documents = [
        { ...matching, id: 'a', url: otherUrl },
        { ...matching, id: 'z', url },
      ]

      expect(rankLexicalCandidates(url, documents)).toEqual({
        ordinary: ['a', 'z'],
        scored: ['z', 'a'],
        exact: ['z'],
      })
    },
  )

  it('fuses unique ranks and breaks ties deterministically', () => {
    expect(
      reciprocalRankFusion(
        [
          ['b', 'b', 'c'],
          ['a', 'd', 'c'],
        ],
        3,
      ),
    ).toEqual(['c', 'a', 'b'])
    expect(rankExactFirst(['b', 'a', 'b'], ['a', 'c', 'd'], 3)).toEqual([
      'b',
      'a',
      'c',
    ])
  })

  it('measures graded relevance and reciprocal rank without counting duplicates', () => {
    const metrics = measureRanking(
      ['noise', 'second', 'second', 'first'],
      ['first', 'second', 'third'],
      2,
    )
    expect(metrics.recall).toBeCloseTo(1 / 3)
    expect(metrics.ndcg).toBeCloseTo(2 / Math.log2(3) / (3 + 2 / Math.log2(3)))
    expect(metrics.mrr).toBe(0.5)
    expect(measureRanking(['noise', 'first'], ['first'], 1)).toEqual({
      recall: 0,
      ndcg: 0,
      mrr: 0.5,
    })
    expect(measureRanking(['noise'], ['first'])).toEqual({
      recall: 0,
      ndcg: 0,
      mrr: 0,
    })
  })
})
