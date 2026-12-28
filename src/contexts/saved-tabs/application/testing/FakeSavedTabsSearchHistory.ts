import type { SavedTabsSearchHistoryPort } from '@/contexts/saved-tabs/application/ports/SavedTabsSearchHistoryPort'

/**
 * `SavedTabsSearchHistoryPort` のインメモリ Fake（Issue #1200）。
 *
 * 実 adapter（`ChromeSavedTabsSearchHistory`）と同じ意味論を再現する:
 * 先頭が最新、重複排除、trim、最大 50 件、1 件あたり最大 2048 文字
 * （超過は Error）、空白のみの記録は無変更、削除は対象以外を保持する。
 * 実 adapter との振る舞い一致は
 * `SavedTabsSearchHistoryContract.test.ts` の共通契約テストで検証する。
 * 永続化とロック協調は持たないため、タイミング依存の検証には使わない。
 */
export const createFakeSavedTabsSearchHistory = (
  initialEntries: readonly string[] = [],
): SavedTabsSearchHistoryPort => {
  const LIMIT = 50
  const MAX_LENGTH = 2048
  let entries: string[] = [...initialEntries]
  const listeners = new Set<(removed: readonly string[]) => void>()

  const record = (query: string): string[] => {
    const value = query.trim()
    if (value.length > MAX_LENGTH) {
      throw new Error('Search history entry is too long')
    }
    if (!value) {
      return [...entries]
    }
    const next = [value, ...entries.filter((entry) => entry !== value)].slice(
      0,
      LIMIT,
    )
    const changed = JSON.stringify(next) !== JSON.stringify(entries)
    entries = next
    if (changed) {
      // 実 adapter はストレージ変更で listener([]) を呼ぶ（記録では
      // 削除項目は無い）。履歴が変わらない記録では通知しない。
      for (const listener of listeners) {
        listener([])
      }
    }
    return [...entries]
  }

  return {
    read: async () => [...entries],
    record: async (query) => record(query),
    schedule: async (query, signal) => {
      // 実 adapter と同じ順序: trim・長さ検証・空文字処理を abort
      // 判定より先に行う（空文字は現在の履歴をそのまま返す）。
      const value = query.trim()
      if (value.length > MAX_LENGTH) {
        throw new Error('Search history entry is too long')
      }
      if (!value) {
        return [...entries]
      }
      if (signal.aborted) {
        throw new DOMException(
          'Search history operation cancelled',
          'AbortError',
        )
      }
      return record(query)
    },
    remove: async (query) => {
      const value = query.trim()
      const removed = entries.filter((entry) => entry === value)
      entries = entries.filter((entry) => entry !== value)
      if (removed.length > 0) {
        for (const listener of listeners) {
          listener(removed)
        }
      }
      return [...entries]
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
