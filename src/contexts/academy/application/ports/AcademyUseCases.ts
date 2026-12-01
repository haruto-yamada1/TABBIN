import type { createCompletePracticeStepUseCase } from '../use-cases/CompletePracticeStepUseCase'
import type { createGetAcademyProgressUseCase } from '../use-cases/GetAcademyProgressUseCase'
import type { createRecordGuideViewedUseCase } from '../use-cases/RecordGuideViewedUseCase'
import type { createRecordVideoProgressUseCase } from '../use-cases/RecordVideoProgressUseCase'
import type { createResetProgressUseCase } from '../use-cases/ResetProgressUseCase'
import type { createSkipLessonUseCase } from '../use-cases/SkipLessonUseCase'
import type { createStartLessonUseCase } from '../use-cases/StartLessonUseCase'

/** 画面・練習セッションが実装詳細に依存しないための契約。 */
export type AcademyUseCases = {
  readonly completePracticeStep: ReturnType<typeof createCompletePracticeStepUseCase>
  readonly getProgress: ReturnType<typeof createGetAcademyProgressUseCase>
  readonly recordGuideViewed: ReturnType<typeof createRecordGuideViewedUseCase>
  readonly recordVideoProgress: ReturnType<typeof createRecordVideoProgressUseCase>
  readonly resetProgress: ReturnType<typeof createResetProgressUseCase>
  readonly skipLesson: ReturnType<typeof createSkipLessonUseCase>
  readonly startLesson: ReturnType<typeof createStartLessonUseCase>
}
