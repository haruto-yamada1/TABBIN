import type { AcademyPorts } from '@/contexts/academy/application/ports/AcademyPorts'
import { createCompletePracticeStepUseCase } from '@/contexts/academy/application/use-cases/CompletePracticeStepUseCase'
import { createGetAcademyProgressUseCase } from '@/contexts/academy/application/use-cases/GetAcademyProgressUseCase'
import { createRecordGuideViewedUseCase } from '@/contexts/academy/application/use-cases/RecordGuideViewedUseCase'
import { createRecordVideoProgressUseCase } from '@/contexts/academy/application/use-cases/RecordVideoProgressUseCase'
import { createResetProgressUseCase } from '@/contexts/academy/application/use-cases/ResetProgressUseCase'
import { createSkipLessonUseCase } from '@/contexts/academy/application/use-cases/SkipLessonUseCase'
import { createStartLessonUseCase } from '@/contexts/academy/application/use-cases/StartLessonUseCase'
import { ACADEMY_LESSONS } from '@/contexts/academy/domain/academyCatalog'
import { createChromeAcademyProgressRepository } from '@/contexts/academy/infrastructure/ChromeAcademyProgressRepository'

/**
 * Academy UseCase 群の本番配線。ports の一部差し替えは E2E harness が
 * 合成教材で検証する場合に限る（repository は本番 adapter が既定）。
 */
export const createAcademyUseCases = (
  overrides: Partial<AcademyPorts> = {},
) => {
  const ports: AcademyPorts = {
    repository: createChromeAcademyProgressRepository(),
    lessons: ACADEMY_LESSONS,
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
    ...overrides,
  }
  return {
    startLesson: createStartLessonUseCase(ports),
    recordGuideViewed: createRecordGuideViewedUseCase(ports),
    recordVideoProgress: createRecordVideoProgressUseCase(ports),
    completePracticeStep: createCompletePracticeStepUseCase(ports),
    skipLesson: createSkipLessonUseCase(ports),
    resetProgress: createResetProgressUseCase(ports),
    getProgress: createGetAcademyProgressUseCase(ports),
    exportRawProgress: async () => ports.repository.exportRaw(),
  }
}
