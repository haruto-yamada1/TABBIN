import type {
  PracticeBrowserAction,
  PracticeSnapshotDto,
} from '@/contexts/academy/application/dto/PracticeSessionDto'

/** 練習評価は隔離済みsessionの観測・checkpointだけに依存する。 */
export type PracticeSessionPort = {
  readonly getSnapshot: () => PracticeSnapshotDto
  readonly getBrowserActions: () => readonly PracticeBrowserAction[]
  readonly subscribe: (listener: () => void) => () => void
  readonly captureCheckpoint: () => () => Promise<void>
}
