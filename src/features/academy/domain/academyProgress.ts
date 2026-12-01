// 段階移行中の互換入口。新規consumerはAcademyの公開APIを利用する。
export {
  VIDEO_WATCH_THRESHOLD,
  VIDEO_MAX_SAMPLE_GAP_SECONDS,
  createLessonProgress,
  getVideoWatchedAt,
  deriveLessonState,
  aggregateProgress,
} from '@/contexts/academy/public-api'
