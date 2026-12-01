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
