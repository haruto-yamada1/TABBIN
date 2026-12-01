// 段階移行中の互換入口。新規consumerはAcademyの公開APIを利用する。
export {
  ACADEMY_MESSAGES,
  ACADEMY_LESSONS,
  ACADEMY_COURSES,
  validateCatalog,
} from '@/contexts/academy/public-api'
