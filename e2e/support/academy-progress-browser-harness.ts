import { createAcademyUseCases } from '@/app/composition/createAcademyUseCases'
import { ACADEMY_LESSONS } from '@/contexts/academy/public-api'

const useCases = createAcademyUseCases()
const firstLessonId = 'pin-extension'

const videoRestartSmoke = async (phase: 'fresh' | 'verify') => {
  const lesson = ACADEMY_LESSONS.find(
    (item) => item.lessonId === 'pin-extension',
  )
  if (!lesson) {
    throw new Error('Video smoke catalog lesson missing')
  }
  let time = 1000
  // Synthetic duration/asset evidence must not become the real lesson's viewing fact.
  const syntheticLesson = {
    ...lesson,
    lessonId: 'restart-video-smoke',
    assets: lesson.assets.map((asset) => ({
      ...asset,
      assetId: `restart-smoke-${asset.assetId}`,
      status: 'available' as const,
      durationSeconds: asset.locale === 'en' ? 100 : 60,
    })),
  }
  const smokeUseCases = createAcademyUseCases({
    lessons: [syntheticLesson],
    now: () => time,
    newId: () => crypto.randomUUID(),
  })
  if (phase === 'fresh') {
    const attempt = await smokeUseCases.startLesson('restart-video-smoke')
    const record = smokeUseCases.recordVideoProgress
    await syntheticLesson.assets
      .toSorted((left, right) => left.locale.localeCompare(right.locale))
      .reduce(async (previousAsset, asset) => {
        await previousAsset
        const sample = {
          ...attempt,
          sessionId: asset.assetId,
          assetId: asset.assetId,
          playing: true,
          seeking: false,
        }
        const seconds = asset.locale === 'en' ? 1 : 54
        await record({ ...sample, sequence: 0, positionSeconds: 0 })
        await Array.from({ length: seconds }, (_, index) => index + 1).reduce(
          async (previous, sequence) => {
            await previous
            time += 1000
            await record({ ...sample, sequence, positionSeconds: sequence })
          },
          Promise.resolve(),
        )
      }, Promise.resolve())
  }
  const progress = await smokeUseCases.getProgress()
  const videoLesson = progress.lessons[0]
  if (!videoLesson?.mastered || !videoLesson.videoWatched) {
    throw new Error('Asset-specific video evidence was not retained')
  }
  return videoLesson
}

export const runAcademyPersistenceSmoke = async (phase: 'fresh' | 'verify') => {
  if (phase === 'fresh') {
    const attempt = await useCases.startLesson(firstLessonId)
    await useCases.skipLesson(attempt)
  }
  const video = await videoRestartSmoke(phase)
  const progress = await useCases.getProgress()
  const first = progress.lessons.find(
    (lesson) => lesson.lessonId === firstLessonId,
  )
  if (
    !first ||
    first.startedAt === null ||
    first.skippedAt === null ||
    first.mastered ||
    first.videoWatched ||
    first.practiceCompleted
  ) {
    throw new Error('Academy independent progress was not retained')
  }
  return {
    first,
    summary: progress.summary,
    video,
  }
}

Object.assign(globalThis, {
  __tabbinAcademySmoke: { ...useCases, runAcademyPersistenceSmoke },
})
