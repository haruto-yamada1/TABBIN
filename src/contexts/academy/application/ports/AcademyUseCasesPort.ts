import type { createCompletePracticeStepUseCase } from '@/contexts/academy/application/use-cases/CompletePracticeStepUseCase'
import type { createGetAcademyProgressUseCase } from '@/contexts/academy/application/use-cases/GetAcademyProgressUseCase'
import type { createRecordGuideViewedUseCase } from '@/contexts/academy/application/use-cases/RecordGuideViewedUseCase'
import type { createRecordVideoProgressUseCase } from '@/contexts/academy/application/use-cases/RecordVideoProgressUseCase'
import type { createResetProgressUseCase } from '@/contexts/academy/application/use-cases/ResetProgressUseCase'
import type { createSkipLessonUseCase } from '@/contexts/academy/application/use-cases/SkipLessonUseCase'
import type { createStartLessonUseCase } from '@/contexts/academy/application/use-cases/StartLessonUseCase'

/** 画面・練習セッションが実装詳細に依存しないための契約。 */
export type AcademyUseCases = {
  readonly completePracticeStep: ReturnType<
    typeof createCompletePracticeStepUseCase
  >
  readonly getProgress: ReturnType<typeof createGetAcademyProgressUseCase>
  readonly recordGuideViewed: ReturnType<typeof createRecordGuideViewedUseCase>
  readonly recordVideoProgress: ReturnType<
    typeof createRecordVideoProgressUseCase
  >
  readonly resetProgress: ReturnType<typeof createResetProgressUseCase>
  readonly skipLesson: ReturnType<typeof createSkipLessonUseCase>
  readonly startLesson: ReturnType<typeof createStartLessonUseCase>
}
