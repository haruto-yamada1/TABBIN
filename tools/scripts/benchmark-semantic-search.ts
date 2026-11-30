import { parseArgs } from 'node:util'

import type {
  BenchmarkDocument,
  BenchmarkQuery,
} from './semantic-search/fixture'
import { documents, queries } from './semantic-search/fixture'
import { openBenchmarkOllama } from './semantic-search/ollama'
import {
  measureRanking,
  rankExactFirst,
  rankLexicalCandidates,
  rankSemanticCandidates,
  reciprocalRankFusion,
} from './semantic-search/ranking'

const topK = 10
const batchSize = 64
const samples = 24
const sizes = [1_000, 10_000]

const { values } = parseArgs({
  options: {
    model: { type: 'string' },
    scale: { type: 'boolean' },
  },
})

if (!values.model) {
  throw new Error('Pass an installed model with --model')
}
const ollama = await openBenchmarkOllama(values.model)
const { model, version, digest, modelBytes } = ollama
const report = (value: object) => {
  console.log(JSON.stringify(value))
}

report({ model, ollamaVersion: version, digest, modelBytes, batchSize })

const requireEntry = <Value>(value: Value | undefined): Value => {
  if (value === undefined) {
    throw new Error('Missing benchmark entry')
  }
  return value
}

const buildVectors = async (sources: readonly BenchmarkDocument[]) => {
  const entries: { id: string; vector: Float32Array }[] = []
  let peakSampledRss = process.memoryUsage.rss()
  const cpuStart = process.cpuUsage()
  const start = performance.now()
  const offsets = Array.from(
    { length: Math.ceil(sources.length / batchSize) },
    (_, index) => index * batchSize,
  )
  await offsets.reduce(async (previous, offset) => {
    await previous
    const batch = sources.slice(offset, offset + batchSize)
    const inputs = batch.map(({ title, url, domain }) =>
      ollama.documentInput(title, url, domain),
    )
    const vectors = await ollama.embedBatch(inputs)
    entries.push(
      ...batch.map(({ id }, index) => ({
        id,
        vector: requireEntry(vectors[index]),
      })),
    )
    peakSampledRss = Math.max(peakSampledRss, process.memoryUsage.rss())
  }, Promise.resolve())

  const cpu = process.cpuUsage(cpuStart)
  return {
    entries,
    buildMs: performance.now() - start,
    clientCpuMs: (cpu.user + cpu.system) / 1000,
    peakSampledClientRssBytes: peakSampledRss,
    vectorBytes: entries.reduce(
      (total, { vector }) => total + vector.byteLength,
      0,
    ),
  }
}

const queryInScope = (query: BenchmarkQuery, document: BenchmarkDocument) =>
  (!query.membership || document.memberships.includes(query.membership)) &&
  (!query.favoritesOnly || document.favorite)

const fixtureIndex = await buildVectors(documents)
const fixtureVectors = await ollama.embedBatch(
  queries.map(({ query }) => ollama.queryInput(query)),
)
report({
  kind: 'fixture',
  documents: documents.length,
  queries: queries.length,
  dimensions: requireEntry(fixtureVectors[0]).length,
})

const modes = ['domain', 'custom'] as const
for (const mode of modes) {
  const results = queries.map((query, index) => {
    const sources = documents.filter((document) =>
      queryInScope(query, document),
    )
    const enabledIds = new Set(sources.map(({ id }) => id))
    const candidates = fixtureIndex.entries.filter(({ id }) =>
      enabledIds.has(id),
    )
    const semantic = rankSemanticCandidates(
      requireEntry(fixtureVectors[index]),
      candidates,
      topK,
    )
    const { ordinary, scored, exact } = rankLexicalCandidates(
      query.query,
      sources,
      mode,
    )
    return {
      query,
      rankings: {
        ordinary: ordinary.slice(0, topK),
        semantic,
        rrf: reciprocalRankFusion([scored.slice(0, topK), semantic], topK),
        exactFirst: rankExactFirst(exact, semantic, topK),
      },
    }
  })

  for (const kind of ['ambiguous', 'exact'] as const) {
    const cohort = results.filter(({ query }) => query.kind === kind)
    const variants = ['ordinary', 'semantic', 'rrf', 'exactFirst'] as const
    for (const variant of variants) {
      const metrics = cohort.map(({ query, rankings }) =>
        measureRanking(rankings[variant], query.relevant, topK),
      )
      const average = (metric: 'recall' | 'ndcg' | 'mrr') =>
        metrics.reduce((sum, entry) => sum + entry[metric], 0) / metrics.length
      const expectedFirst = cohort.filter(({ query }) => query.expectedFirst)
      const top1 = expectedFirst.filter(
        ({ query, rankings }) => rankings[variant][0] === query.expectedFirst,
      )
      report({
        kind: 'ranking',
        mode,
        queryKind: kind,
        variant,
        count: cohort.length,
        recall: average('recall'),
        ndcg: average('ndcg'),
        mrr: average('mrr'),
        exactTop1: top1.length,
        exactTop1Checks: expectedFirst.length,
      })
    }
  }
}

const summaries = (times: number[]) => {
  const sorted = times.toSorted((a, b) => a - b)
  const percentile = (p: number) => sorted[Math.ceil(sorted.length * p) - 1]
  return { p50: percentile(0.5), p95: percentile(0.95) }
}

const topics = [
  'network diagnostics',
  'デザインシステム',
  'database maintenance',
  '気象データ',
  'music theory',
  '語学学習',
  'railway history',
  'アクセシビリティ',
  'privacy settings',
  '植物の育成',
]
const scaleSource = (position: number): BenchmarkDocument => {
  const domain = `bench-${position % 24}.example`
  return {
    id: `synthetic-${position}`,
    url: `https://${domain}/archive/${position}`,
    title: `${requireEntry(topics[position % topics.length])} — Reference ${position}`,
    domain,
    memberships: ['benchmark'],
    favorite: false,
  }
}

const measureScale = async (count: number) => {
  report({ kind: 'index-start', count })
  const sources = Array.from({ length: count }, (_, index) =>
    scaleSource(index),
  )
  const { entries, ...build } = await buildVectors(sources)
  const inference: number[] = []
  const ranking: number[] = []
  const combined: number[] = []
  await queries.slice(0, samples).reduce(async (previous, { query }) => {
    await previous
    const start = performance.now()
    const [queryVector] = await ollama.embedBatch([ollama.queryInput(query)])
    const rankStart = performance.now()
    const result = rankSemanticCandidates(
      requireEntry(queryVector),
      entries,
      topK,
    )
    const elapsed = performance.now() - start
    if (result.length !== topK) {
      throw new Error('The full synthetic index must return ten candidates')
    }
    inference.push(rankStart - start)
    ranking.push(elapsed - (rankStart - start))
    combined.push(elapsed)
  }, Promise.resolve())
  report({
    kind: 'scale',
    count,
    samples,
    ...build,
    warmInferenceMs: summaries(inference),
    warmRankingMs: summaries(ranking),
    warmCombinedMs: summaries(combined),
  })
}

if (values.scale) {
  const firstQuery = ollama.queryInput(requireEntry(queries[0]).query)
  await ollama.embedBatch([firstQuery], { unloadAfter: true })
  const coldStart = performance.now()
  await ollama.embedBatch([firstQuery])
  report({ kind: 'cold-query', elapsedMs: performance.now() - coldStart })

  await sizes.reduce(async (previous, count) => {
    await previous
    await measureScale(count)
  }, Promise.resolve())
}
