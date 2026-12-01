// 段階移行中の互換入口。新規consumerはAcademyの公開APIを利用する。
export {
  practiceRequirementSchema,
  lessonStepSchema,
  lessonAssetSchema,
  lessonSchema,
  courseSchema,
  videoEvidenceSchema,
  lessonProgressSchema,
} from '@/contexts/academy/public-api'
export type {
  VideoEvidence,
  Course,
  Lesson,
  LessonStep,
  LessonAsset,
  PracticeRequirement,
  LessonProgress,
} from '@/contexts/academy/public-api'
