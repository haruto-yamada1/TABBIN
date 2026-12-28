import { describe, expect, it, vi } from 'vitest'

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
  type ChangeListener = (
    changes: Record<string, { newValue?: unknown; oldValue?: unknown }>,
    area: string,
  ) => void
  const changeListeners = new Set<ChangeListener>()
  const storage = {
    get: async (key: string) => ({ [key]: values[key] }),
    set: async (value: Record<string, unknown>) => {
      // chrome.storage の onChanged と同様、変更を購読者へ配送する。
      const changed: Record<
        string,
        { newValue?: unknown; oldValue?: unknown }
      > = {}
      for (const [key, newValue] of Object.entries(value)) {
        changed[key] = { newValue, oldValue: values[key] }
      }
      Object.assign(values, value)
      for (const listener of changeListeners) {
        listener(changed, 'local')
      }
    },
  }
  const changes = {
    addListener: (listener: ChangeListener) => {
      changeListeners.add(listener)
    },
    removeListener: (listener: ChangeListener) => {
      changeListeners.delete(listener)
    },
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

    it('abort 済み signal でも空白のみの schedule は現在の履歴を返す', async () => {
      const port = createPort()
      await port.record('alpha')
      const controller = new AbortController()
      controller.abort()
      await expect(port.schedule('   ', controller.signal)).resolves.toEqual([
        'alpha',
      ])
      await expect(port.read()).resolves.toEqual(['alpha'])
    })

    it('購読すると変更が通知され、無変更では通知されず、解除後は通知されない', async () => {
      const port = createPort()
      const listener = vi.fn()
      const unsubscribe = port.subscribe(listener)
      await port.record('alpha')
      expect(listener).toHaveBeenCalledTimes(1)
      expect(listener).toHaveBeenLastCalledWith([])
      await port.record('alpha')
      expect(listener).toHaveBeenCalledTimes(1)
      await port.remove('alpha')
      expect(listener).toHaveBeenCalledTimes(2)
      expect(listener).toHaveBeenLastCalledWith(['alpha'])
      unsubscribe()
      await port.record('beta')
      expect(listener).toHaveBeenCalledTimes(2)
    })
  },
)
