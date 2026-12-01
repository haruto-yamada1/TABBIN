import { describe, expect, it } from 'vitest'

import type { SavedTabsSearchHistoryPort } from '@/contexts/saved-tabs/application/ports/SavedTabsSearchHistoryPort'
import { createFakeSavedTabsSearchHistory } from '@/contexts/saved-tabs/application/testing/FakeSavedTabsSearchHistory'

import { createChromeSavedTabsSearchHistory } from './ChromeSavedTabsSearchHistory'

/**
 * Issue #1200: Fake と実 adapter の共通契約テスト。
 *
 * `SavedTabsSearchHistoryPort` の意味論（最新順・重複排除・trim・
 * 上限・検証エラー・abort）が実装ごとに乖離しないことを、同じ
 * ケース群を両実装へ流して保証する。永続化やロック協調など
 * adapter 固有の性質は各実装専用のテストで扱う。
 */

/** 実 adapter をインメモリ storage と素通しロックで生成する。 */
const createRealAdapter = (): SavedTabsSearchHistoryPort => {
  const values: Record<string, unknown> = {}
  const storage = {
    get: async (key: string) => ({ [key]: values[key] }),
    set: async (value: Record<string, unknown>) => {
      Object.assign(values, value)
    },
  }
  const changes = {
    addListener: () => undefined,
    removeListener: () => undefined,
  }
  const runExclusive = async <T>(operation: () => Promise<T>): Promise<T> =>
    operation()
  const runForQuery = async <T>(
    _query: string,
    _signal: AbortSignal | undefined,
    operation: () => Promise<T>,
  ): Promise<T> => operation()
  return createChromeSavedTabsSearchHistory({
    storage,
    changes,
    runExclusive,
    runForQuery,
  })
}

const implementations: readonly (readonly [
  string,
  () => SavedTabsSearchHistoryPort,
])[] = [
  ['Fake (in-memory)', () => createFakeSavedTabsSearchHistory()],
  ['実 adapter (chrome storage 境界を注入)', createRealAdapter],
]

describe.each(implementations)(
  'SavedTabsSearchHistoryPort 共通契約: %s',
  (_name, createPort) => {
    it('初期状態は空で、記録すると最新が先頭になる', async () => {
      const port = createPort()
      await expect(port.read()).resolves.toEqual([])
      await expect(port.record('first')).resolves.toEqual(['first'])
      await expect(port.record('second')).resolves.toEqual(['second', 'first'])
      await expect(port.read()).resolves.toEqual(['second', 'first'])
    })

    it('前後の空白を除去し、重複は最新位置へ寄せる', async () => {
      const port = createPort()
      await port.record('  alpha  ')
      await port.record('beta')
      await expect(port.record(' alpha ')).resolves.toEqual(['alpha', 'beta'])
    })

    it('空白のみの記録は無変更で現在の履歴を返す', async () => {
      const port = createPort()
      await port.record('alpha')
      await expect(port.record('   ')).resolves.toEqual(['alpha'])
    })

    it('長すぎるクエリは検証エラーで拒否し、履歴を変えない', async () => {
      const port = createPort()
      await port.record('alpha')
      await expect(port.record('x'.repeat(2049))).rejects.toBeInstanceOf(Error)
      await expect(port.read()).resolves.toEqual(['alpha'])
    })

    it('削除は対象だけを取り除き、無い項目の削除は無変更', async () => {
      const port = createPort()
      await port.record('alpha')
      await port.record('beta')
      await expect(port.remove(' alpha ')).resolves.toEqual(['beta'])
      await expect(port.remove('missing')).resolves.toEqual(['beta'])
    })

    it('上限 50 件を超えると古いものから evict される', async () => {
      const port = createPort()
      // 記録順が意味を持つため、直列に await する
      await Array.from({ length: 51 }, (_, index) => `query-${index}`).reduce(
        async (previous, query) => {
          await previous
          await port.record(query)
        },
        Promise.resolve(),
      )
      const entries = await port.read()
      expect(entries).toHaveLength(50)
      expect(entries[0]).toBe('query-50')
      expect(entries).not.toContain('query-0')
    })

    it('abort 済み signal の schedule は拒否され記録されない', async () => {
      const port = createPort()
      const controller = new AbortController()
      controller.abort()
      await expect(
        port.schedule('alpha', controller.signal),
      ).rejects.toBeInstanceOf(Error)
      await expect(port.read()).resolves.toEqual([])
    })
  },
)
