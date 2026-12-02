/** Academyの既存Domain契約を公開する移行用API。 */
export { emptyAcademyState } from './domain/AcademyProgressRepository'
export type {
  AcademyState,
  AcademyProgressRepository,
} from './domain/AcademyProgressRepository'
export {
  ACADEMY_MESSAGES,
  ACADEMY_LESSONS,
  ACADEMY_COURSES,
  validateCatalog,
} from './domain/academyCatalog'
export {
  VIDEO_WATCH_THRESHOLD,
  VIDEO_MAX_SAMPLE_GAP_SECONDS,
  createLessonProgress,
  getVideoWatchedAt,
  deriveLessonState,
  aggregateProgress,
} from './domain/academyProgress'
export {
  practiceRequirementSchema,
  lessonStepSchema,
  lessonAssetSchema,
  lessonSchema,
  courseSchema,
  videoEvidenceSchema,
  lessonProgressSchema,
} from './domain/academySchemas'
export type {
  VideoEvidence,
  Course,
  Lesson,
  LessonStep,
  LessonAsset,
  PracticeRequirement,
  LessonProgress,
} from './domain/academySchemas'
export { getDomainPracticeSteps } from './domain/domainPracticeLessons'
export type { DomainPracticeStep } from './domain/domainPracticeLessons'
export type { AcademyProgressDto } from './application/dto/AcademyProgressDto'
export type { PracticeSeed } from './application/dto/PracticeSessionDto'
export type { PracticeBrowserAction } from './application/dto/PracticeSessionDto'
export type { PracticeSnapshotDto } from './application/dto/PracticeSessionDto'
export type { AcademyPorts } from './application/ports/AcademyPorts'
export type { LessonAttempt } from './application/ports/AcademyPorts'
export type { VideoProgressCommand } from './application/ports/AcademyPorts'
export type { PracticeStepCommand } from './application/ports/AcademyPorts'
export { canPracticeWithSamples } from './application/services/AcademyPracticeService'
export { AcademyCommandError } from './application/services/AcademyProgressService'
export { findLesson } from './application/services/AcademyProgressService'
export { currentAttempt } from './application/services/AcademyProgressService'
export { prerequisitesMet } from './application/services/AcademyProgressService'
export type { DomainPracticeChange } from './application/services/DomainPracticeAssessmentService'
export { isDomainPracticeStepComplete } from './application/services/DomainPracticeAssessmentService'
export { createCompletePracticeStepUseCase } from './application/use-cases/CompletePracticeStepUseCase'
export { createGetAcademyProgressUseCase } from './application/use-cases/GetAcademyProgressUseCase'
export { hasAcademyScreenGuide } from './application/use-cases/RecordGuideViewedUseCase'
export { createRecordGuideViewedUseCase } from './application/use-cases/RecordGuideViewedUseCase'
export { createRecordVideoProgressUseCase } from './application/use-cases/RecordVideoProgressUseCase'
export { createResetProgressUseCase } from './application/use-cases/ResetProgressUseCase'
export { createSkipLessonUseCase } from './application/use-cases/SkipLessonUseCase'
export { createStartLessonUseCase } from './application/use-cases/StartLessonUseCase'
export {
  academyGuides,
  getAcademyGuide,
  getAcademyRelatedRoute,
} from './application/academyLessonGuide'
export { academyUiMessages } from './application/dto/academyUiMessagesDto'
export { practiceMessages } from './application/dto/practiceMessagesDto'
export { screenGuideMessages } from './application/dto/screenGuideMessagesDto'
