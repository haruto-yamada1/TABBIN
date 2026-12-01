// 段階移行中の互換入口。新規consumerはAcademyの公開APIを利用する。
export { emptyAcademyState } from '@/contexts/academy/public-api'
export type {
  AcademyState,
  AcademyProgressRepository,
} from '@/contexts/academy/public-api'
