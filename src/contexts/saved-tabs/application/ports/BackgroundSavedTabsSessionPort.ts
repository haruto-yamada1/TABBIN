import type { PersistenceV2Snapshot } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import type { ExpiredUrlRecoveryState } from '@/contexts/saved-tabs/domain/services/ExpiredUrlRecoveryService'

/** 保存操作に必要な論理状態。IndexedDB adapter に依存しない。 */
export type SavedTabsMutableState = {
  -readonly [
    Key in keyof PersistenceV2Snapshot
  ]: PersistenceV2Snapshot[Key][number][]
}

/** トランザクション境界を注入する。 */
export type NativeSession = {
  readonly runUndoableWithExpiredUrls: <Result>(
    operation: (
      state: ExpiredUrlRecoveryState,
      cutoff: number,
    ) => Promise<Result> | Result,
    clock: () => number,
  ) => Promise<{ readonly result: Result; readonly undo?: () => Promise<void> }>

  readonly runWithExpiredUrls: <Result>(
    operation: (state: ExpiredUrlRecoveryState) => Promise<Result> | Result,
  ) => Promise<Result>
  readonly run: <Result>(
    operation: (state: SavedTabsMutableState) => Promise<Result> | Result,
  ) => Promise<Result>
  /** 確定直前に transaction 内で同期検査し、例外なら何も書き込まずにそのまま返す。 */
  readonly runGuarded: <Result>(
    operation: (state: SavedTabsMutableState) => Promise<Result> | Result,
    assertCanCommit: () => void,
  ) => Promise<Result>
}
