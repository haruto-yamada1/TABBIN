import { Buffer } from 'node:buffer'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

import type { Page } from 'playwright'
import { chromium, firefox } from 'playwright'

import { createFirefoxSmokeProcessEnvironment } from './firefoxSmokeEnvironment.ts'

const benchmarkPage = 'https://tabbin-semantic-search.invalid/'
const writeBatchSize = 128
const warmReadSamples = 12

type Candidate = {
  readonly id: string
  readonly vector: Float32Array
}

type EncodedCandidate = {
  readonly id: string
  readonly bytes: string
}

type StorageOperation =
  | { readonly kind: 'write'; readonly candidates: readonly EncodedCandidate[] }
  | {
      readonly kind: 'read'
      readonly expectedCount: number
      readonly expectedBytes: number
      readonly representatives: readonly EncodedCandidate[]
      readonly samples: number
    }

export type BrowserStorageMeasurement = {
  readonly browser: 'chromium' | 'firefox'
  readonly browserVersion: string | null
  readonly recordCount: number
  readonly vectorBytes: number
  readonly writeMs: number
  readonly reopenMs: number
  readonly coldReadMs: number
  readonly warmReadMs: {
    readonly p50: number
    readonly p95: number
    readonly samples: number
  }
  readonly originUsageEstimateBytes: number | null
  readonly verifiedVectors: number
}

const encodeCandidate = ({ id, vector }: Candidate): EncodedCandidate => ({
  id,
  bytes: Buffer.from(
    vector.buffer,
    vector.byteOffset,
    vector.byteLength,
  ).toString('base64'),
})

const runStorageOperation = async (page: Page, operation: StorageOperation) =>
  page.evaluate(async (operation) => {
    const store = 'vectors'
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('tabbin-semantic-search-benchmark', 1)
      request.addEventListener('upgradeneeded', () => {
        request.result.createObjectStore(store, { keyPath: 'id' })
      })
      request.addEventListener('success', () => {
        resolve(request.result)
      })
      request.addEventListener('error', () => {
        reject(request.error ?? new Error('IndexedDB benchmark open failed.'))
      })
      request.addEventListener('blocked', () => {
        reject(
          new Error('Semantic search benchmark database open was blocked.'),
        )
      })
    })
    const transactionComplete = async (transaction: IDBTransaction) =>
      new Promise<void>((resolve, reject) => {
        transaction.addEventListener('complete', () => {
          resolve()
        })
        transaction.addEventListener('abort', () => {
          reject(
            transaction.error ?? new Error('IndexedDB transaction aborted.'),
          )
        })
      })

    try {
      if (operation.kind === 'write') {
        const rows = operation.candidates.map(({ id, bytes }) => ({
          id,
          vector: new Float32Array(Uint8Array.fromBase64(bytes).buffer),
        }))
        const started = performance.now()
        const transaction = database.transaction(store, 'readwrite')
        const completed = transactionComplete(transaction)
        const records = transaction.objectStore(store)
        for (const row of rows) {
          records.add(row)
        }
        await completed
        return {
          kind: 'write' as const,
          elapsedMs: performance.now() - started,
        }
      }

      const read = async () => {
        const started = performance.now()
        const transaction = database.transaction(store, 'readonly')
        const completed = transactionComplete(transaction)
        const request = transaction.objectStore(store).getAll()
        await completed
        const rows: unknown[] = request.result
        return { elapsedMs: performance.now() - started, rows }
      }
      const cold = await read()
      const isStoredCandidate = (row: unknown): row is Candidate =>
        row !== null &&
        typeof row === 'object' &&
        'id' in row &&
        typeof row.id === 'string' &&
        'vector' in row &&
        row.vector instanceof Float32Array
      const representatives = new Map(
        operation.representatives.map(({ id, bytes }) => [
          id,
          Uint8Array.fromBase64(bytes),
        ]),
      )
      let vectorBytes = 0
      let verifiedVectors = 0
      for (const row of cold.rows) {
        if (!isStoredCandidate(row)) {
          throw new Error('Unexpected IndexedDB benchmark row.')
        }
        vectorBytes += row.vector.byteLength
        const expected = representatives.get(row.id)
        if (expected === undefined) {
          continue
        }
        const bytes = new Uint8Array(
          row.vector.buffer,
          row.vector.byteOffset,
          row.vector.byteLength,
        )
        if (
          expected.length !== bytes.byteLength ||
          bytes.some((byte, index) => byte !== expected[index])
        ) {
          throw new Error('IndexedDB changed representative vector bytes.')
        }
        verifiedVectors += 1
      }
      if (
        cold.rows.length !== operation.expectedCount ||
        vectorBytes !== operation.expectedBytes ||
        verifiedVectors !== representatives.size
      ) {
        throw new Error('IndexedDB contents did not survive browser restart.')
      }
      const warmSamples = await Array.from({
        length: operation.samples,
      }).reduce<Promise<number[]>>(async (previous) => {
        const samples = await previous
        const { elapsedMs, rows } = await read()
        if (rows.length !== operation.expectedCount) {
          throw new Error('IndexedDB row count changed between reads.')
        }
        samples.push(elapsedMs)
        return samples
      }, Promise.resolve([]))
      const estimate = await navigator.storage.estimate().catch(() => null)
      return {
        kind: 'read' as const,
        coldReadMs: cold.elapsedMs,
        originUsageEstimateBytes: estimate?.usage ?? null,
        recordCount: cold.rows.length,
        vectorBytes,
        verifiedVectors,
        warmSamples,
      }
    } finally {
      database.close()
    }
  }, operation)

const percentile = (values: readonly number[], fraction: number): number =>
  values[Math.max(0, Math.ceil(fraction * values.length) - 1)] ?? 0

export const measureBrowserStorage = async (
  candidates: readonly Candidate[],
  browser: BrowserStorageMeasurement['browser'],
): Promise<BrowserStorageMeasurement> => {
  const root = await mkdtemp(join(tmpdir(), 'tabbin-semantic-search-'))
  const profile = join(root, 'profile')
  const appDataDirectory = join(root, 'app-data')
  const browserType = browser === 'firefox' ? firefox : chromium
  const withProfilePage = async <Result>(
    measure: (page: Page, version: string | null) => Promise<Result>,
  ): Promise<Result> => {
    const context = await browserType.launchPersistentContext(profile, {
      headless: true,
      serviceWorkers: 'block',
      env:
        browser === 'firefox'
          ? createFirefoxSmokeProcessEnvironment({
              environment: process.env,
              platform: process.platform,
              appDataDirectory,
            })
          : process.env,
    })
    try {
      await context.route('**/*', async (route) => {
        if (
          route.request().url() !== benchmarkPage ||
          !route.request().isNavigationRequest()
        ) {
          await route.abort()
          return
        }
        await route.fulfill({
          body: '<!doctype html><title>TABBIN IndexedDB benchmark</title>',
          contentType: 'text/html',
          headers: { 'Content-Security-Policy': "default-src 'none'" },
        })
      })
      const page = context.pages()[0] ?? (await context.newPage())
      await page.goto(benchmarkPage)
      return await measure(page, context.browser()?.version() ?? null)
    } finally {
      await context.close()
    }
  }
  try {
    await mkdir(appDataDirectory)
    const batchOffsets = Array.from(
      { length: Math.ceil(candidates.length / writeBatchSize) },
      (_, index) => index * writeBatchSize,
    )
    const writeMs = await withProfilePage(async (page) =>
      batchOffsets.reduce(async (previous, offset) => {
        const elapsed = await previous
        const result = await runStorageOperation(page, {
          kind: 'write',
          candidates: candidates
            .slice(offset, offset + writeBatchSize)
            .map(encodeCandidate),
        })
        if (result.kind !== 'write') {
          throw new Error('Unexpected IndexedDB benchmark operation.')
        }
        return elapsed + result.elapsedMs
      }, Promise.resolve(0)),
    )
    const representativeIndices = new Set([
      0,
      Math.floor(candidates.length / 2),
      candidates.length - 1,
    ])
    const representatives = candidates
      .filter((_, index) => representativeIndices.has(index))
      .map(encodeCandidate)
    const reopening = performance.now()
    return await withProfilePage(async (page, browserVersion) => {
      const reopenMs = performance.now() - reopening
      const result = await runStorageOperation(page, {
        kind: 'read',
        expectedBytes: candidates.reduce(
          (sum, { vector }) => sum + vector.byteLength,
          0,
        ),
        expectedCount: candidates.length,
        representatives,
        samples: warmReadSamples,
      })
      if (result.kind !== 'read') {
        throw new Error('Unexpected IndexedDB benchmark operation.')
      }
      const warmSamples = result.warmSamples.toSorted(
        (left, right) => left - right,
      )
      const medianPercentile = 0.5
      const tailPercentile = 0.95
      return {
        browser,
        browserVersion,
        coldReadMs: result.coldReadMs,
        originUsageEstimateBytes: result.originUsageEstimateBytes,
        recordCount: result.recordCount,
        reopenMs,
        vectorBytes: result.vectorBytes,
        verifiedVectors: result.verifiedVectors,
        warmReadMs: {
          p50: percentile(warmSamples, medianPercentile),
          p95: percentile(warmSamples, tailPercentile),
          samples: warmSamples.length,
        },
        writeMs,
      }
    })
  } finally {
    if (browser === 'firefox' && process.platform === 'darwin') {
      // Cocoa can add deny-delete ACLs to standard folders under this
      // disposable app-data directory, so remove those ACLs before cleanup.
      await promisify(execFile)('/bin/chmod', ['-RN', appDataDirectory])
    }
    await rm(root, { force: true, recursive: true })
  }
}

if (import.meta.main) {
  const [, , browser, size] = process.argv
  if (
    (browser !== 'chromium' && browser !== 'firefox') ||
    (size !== '1000' && size !== '10000')
  ) {
    throw new Error('Pass chromium or firefox, followed by 1000 or 10000')
  }
  const dimensions = 768
  const candidates = Array.from({ length: Number(size) }, (_, index) => ({
    id: String(index),
    vector: Float32Array.from({ length: dimensions }, (_, dimension) =>
      Math.sin(index + dimension),
    ),
  }))
  console.log(JSON.stringify(await measureBrowserStorage(candidates, browser)))
}
