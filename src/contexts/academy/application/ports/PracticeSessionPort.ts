import type {
  PracticeBrowserAction,
  PracticeSnapshotDto,
} from '@/contexts/academy/application/dto/PracticeSessionDto'

/**
 * 練習評価は隔離済みsessionの観測・checkpointだけに依存する。
 *
 * `getSnapshot` と `getBrowserActions` が返す値は、その時点の状態を
 * 切り取った snapshot でなければならない。後続の操作によって保持済みの
 * 返却値が変わることはなく、呼び出し側は操作前の状態として保持できる。
 * 実装は内部オブジェクトをそのまま返さず、変更の影響を受けない形で
 * 返すこと。
 */
export type PracticeSessionPort = {
  readonly getSnapshot: () => PracticeSnapshotDto
  readonly getBrowserActions: () => readonly PracticeBrowserAction[]
  readonly subscribe: (listener: () => void) => () => void
  readonly captureCheckpoint: () => () => Promise<void>
}
