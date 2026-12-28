import { describe, expect, it } from 'vitest'

import type { AcademyPorts } from '@/contexts/academy/application/ports/AcademyPorts'
import { createCompletePracticeStepUseCase } from '@/contexts/academy/application/use-cases/CompletePracticeStepUseCase'
import { createGetAcademyProgressUseCase } from '@/contexts/academy/application/use-cases/GetAcademyProgressUseCase'
import { createRecordGuideViewedUseCase } from '@/contexts/academy/application/use-cases/RecordGuideViewedUseCase'
import { createRecordVideoProgressUseCase } from '@/contexts/academy/application/use-cases/RecordVideoProgressUseCase'
import { createResetProgressUseCase } from '@/contexts/academy/application/use-cases/ResetProgressUseCase'
import { createSkipLessonUseCase } from '@/contexts/academy/application/use-cases/SkipLessonUseCase'
import { createStartLessonUseCase } from '@/contexts/academy/application/use-cases/StartLessonUseCase'
import { ACADEMY_LESSONS } from '@/contexts/academy/domain/academyCatalog'
import type { AcademyState } from '@/contexts/academy/domain/AcademyProgressRepository'
import { emptyAcademyState } from '@/contexts/academy/domain/AcademyProgressRepository'
import type { Lesson } from '@/contexts/academy/domain/academySchemas'

const setup = () => {
  let state: AcademyState = emptyAcademyState()
  let time = 1000
  let ids = 0
  const lesson: Lesson = {
    lessonId: 'test-lesson',
    courseId: 'test-course',
    contentVersion: 1,
    assessmentVersion: 1,
    titleKey: 'academy.test.title',
    descriptionKey: 'academy.test.description',
    difficulty: 'beginner',
    estimatedMinutes: 1,
    prerequisiteLessonIds: [],
    steps: [
      {
        stepId: 'test-step',
        instructionKey: 'academy.test.step',
        dataTour: 'test-target',
        practiceRequirement: {
          action: 'created-category',
          environment: 'academy-sandbox',
        },
      },
    ],
    assets: [
      {
        assetId: 'test-video',
        kind: 'video',
        locale: 'en',
        path: 'academy/videos/test.en.mp4',
        durationSeconds: 100,
        status: 'available',
      },
    ],
    mastery: { videoRequired: true, practiceStepIds: ['test-step'] },
  }
  const ports: AcademyPorts = {
    lessons: [lesson],
    now: () => time,
    newId: () => `attempt-${++ids}`,
    repository: {
      read: async () => structuredClone(state),
      update: async (change) => {
        state = change(structuredClone(state))
        return structuredClone(state)
      },
      exportRaw: async () => structuredClone(state),
    },
  }
  return {
    ports,
    lesson,
    read: () => state,
    advance: (ms: number) => {
      time += ms
    },
  }
}

describe('Academy application use-cases', () => {
  it('continues existing save lesson viewing without resetting prior facts', async () => {
    const { ports, read } = setup()
    const lesson = ACADEMY_LESSONS.find((item) => item.lessonId === 'save-tabs')
    if (!lesson) {
      throw new Error('Save lesson missing')
    }
    const legacyPorts = {
      ...ports,
      lessons: [{ ...lesson, contentVersion: 2, assessmentVersion: 1 }],
    }
    const attempt = await createStartLessonUseCase(legacyPorts)('save-tabs')
    const sample = {
      ...attempt,
      sessionId: 'before-update',
      sequence: 0,
      assetId: 'save-tabs-en',
      positionSeconds: 0,
      playing: true,
      seeking: false,
      playbackRate: 1,
    }
    await createRecordVideoProgressUseCase(legacyPorts)(sample)
    await createSkipLessonUseCase(legacyPorts)(attempt)
    const before = structuredClone(read().lessons['save-tabs'])
    const currentPorts = { ...ports, lessons: ACADEMY_LESSONS }
    expect(await createStartLessonUseCase(currentPorts)('save-tabs')).toEqual(
      attempt,
    )
    expect(read().lessons['save-tabs']).toMatchObject({
      generation: before?.generation,
      startedAt: before?.startedAt,
      skippedAt: before?.skippedAt,
      video: before?.video,
      practice: before?.practice,
    })
    await expect(
      createRecordVideoProgressUseCase(currentPorts)({
        ...sample,
        sessionId: 'after-update',
      }),
    ).resolves.toBeUndefined()
  })

  it('credits measured double-speed playback but rejects seeking and impossible rates', async () => {
    const { ports, read, advance } = setup()
    const attempt = await createStartLessonUseCase(ports)('test-lesson')
    const record = createRecordVideoProgressUseCase(ports)
    const sample = {
      ...attempt,
      sessionId: 'speed-session',
      assetId: 'test-video',
      playing: true,
      seeking: false,
      playbackRate: 2,
    }
    await record({ ...sample, sequence: 0, positionSeconds: 0 })
    advance(1000)
    await record({ ...sample, sequence: 1, positionSeconds: 2 })
    expect(
      read().lessons['test-lesson']?.video.assets['test-video']?.ranges,
    ).toEqual([[0, 2]])
    advance(1000)
    await record({ ...sample, sequence: 2, positionSeconds: 50, seeking: true })
    advance(1000)
    await record({ ...sample, sequence: 3, positionSeconds: 52 })
    expect(
      read().lessons['test-lesson']?.video.assets['test-video']?.ranges,
    ).toEqual([[0, 2]])
    await expect(
      record({ ...sample, sequence: 4, positionSeconds: 54, playbackRate: 99 }),
    ).rejects.toMatchObject({ code: 'INVALID_EVENT' })
  })

  it('records a viewed screen guide separately from practice and preserves it on skip and replay', async () => {
    const { ports, read, advance } = setup()
    const guidePorts = { ...ports, lessons: ACADEMY_LESSONS }
    const start = createStartLessonUseCase(guidePorts)
    const attempt = await start('domain-mode')
    const record = createRecordGuideViewedUseCase(guidePorts)
    await record(attempt)
    advance(1000)
    await record(attempt)
    await createSkipLessonUseCase(guidePorts)(attempt)
    expect(await start('domain-mode')).toEqual(attempt)
    expect(read().lessons['domain-mode']).toMatchObject({
      guideViewedAt: 1000,
      skippedAt: 2000,
      practice: {},
      video: { assets: {}, legacy: null },
    })
    const progress = await createGetAcademyProgressUseCase(guidePorts)()
    expect(
      progress.lessons.find((item) => item.lessonId === 'domain-mode'),
    ).toMatchObject({
      guideViewedAt: 1000,
      practiceCompleted: false,
      videoWatched: false,
      mastered: false,
    })
    expect(progress.summary.completed).toBe(0)
  })

  it('rejects unsupported guides, obsolete attempts and changed assessments without changing facts', async () => {
    const { ports, read } = setup()
    const guidePorts = { ...ports, lessons: ACADEMY_LESSONS }
    const record = createRecordGuideViewedUseCase(guidePorts)
    await expect(
      record({ lessonId: 'unknown', generation: 'x' }),
    ).rejects.toThrow('UNKNOWN_LESSON')
    const unsupported =
      await createStartLessonUseCase(guidePorts)('pin-extension')
    await expect(record(unsupported)).rejects.toThrow('INVALID_EVENT')
    const attempt =
      await createStartLessonUseCase(guidePorts)('parent-categories')
    await record(attempt)
    const changed = {
      ...guidePorts,
      lessons: ACADEMY_LESSONS.map((lesson) => ({
        ...lesson,
        assessmentVersion: lesson.assessmentVersion + 1,
      })),
    }
    await expect(
      createRecordGuideViewedUseCase(changed)(attempt),
    ).rejects.toThrow('RELEARNING_REQUIRED')
    await createResetProgressUseCase(guidePorts)('parent-categories')
    await expect(record(attempt)).rejects.toThrow('STALE_ATTEMPT')
    const next = await createStartLessonUseCase(guidePorts)('parent-categories')
    await expect(record(attempt)).rejects.toThrow('STALE_ATTEMPT')
    expect(next.generation).not.toBe(attempt.generation)
    expect(
      read().lessons['parent-categories']?.guideViewedAt ?? null,
    ).toBeNull()
    await record(next)
    expect(read().lessons['parent-categories']?.guideViewedAt).toBe(1000)
    await createResetProgressUseCase(guidePorts)()
    expect(
      (await createGetAcademyProgressUseCase(guidePorts)()).lessons.every(
        (lesson) => lesson.guideViewedAt === null,
      ),
    ).toBe(true)
  })

  it('starts once, resumes with same token and preserves independent skip facts', async () => {
    const { ports, read, advance } = setup()
    const start = createStartLessonUseCase(ports)
    const attempt = await start('test-lesson')
    advance(2000)
    await createSkipLessonUseCase(ports)(attempt)
    expect(await start('test-lesson')).toEqual(attempt)
    expect(read().lessons['test-lesson']?.startedAt).toBe(1000)
    expect(read().lessons['test-lesson']?.skippedAt).toBe(3000)
    expect(read().intro).toEqual({ dismissedAt: null, skippedAt: null })
    expect(
      read().lessons['test-lesson']?.video.assets['test-video']?.watchedAt ??
        null,
    ).toBeNull()
  })

  it('records only a validated sandbox achievement; duplicates keep original timestamp', async () => {
    const { ports, read, advance } = setup()
    const attempt = await createStartLessonUseCase(ports)('test-lesson')
    const complete = createCompletePracticeStepUseCase(ports)
    await expect(
      complete({
        ...attempt,
        stepId: 'test-step',
        action: 'deleted-url',
        environment: 'academy-sandbox',
      }),
    ).rejects.toThrow('Academy command rejected:')
    await complete({
      ...attempt,
      stepId: 'test-step',
      action: 'created-category',
      environment: 'academy-sandbox',
    })
    advance(1000)
    await complete({
      ...attempt,
      stepId: 'test-step',
      action: 'created-category',
      environment: 'academy-sandbox',
    })
    expect(read().lessons['test-lesson']?.practice).toEqual({
      'test-step': 1000,
    })
    expect(
      read().lessons['test-lesson']?.video.assets['test-video']?.watchedAt ??
        null,
    ).toBeNull()
  })

  it('counts unique real-time playback and ignores seek, duplicate reports, pause and long gaps', async () => {
    const { ports, read, advance } = setup()
    const attempt = await createStartLessonUseCase(ports)('test-lesson')
    const record = createRecordVideoProgressUseCase(ports)
    const sample = {
      ...attempt,
      sessionId: 'session',
      assetId: 'test-video',
      playing: true,
      seeking: false,
    }
    await record({ ...sample, sequence: 0, positionSeconds: 0 })
    await Array.from({ length: 9 }, (_, index) => index + 1).reduce(
      async (previous, i) => {
        await previous
        advance(10000)
        await record({ ...sample, sequence: i, positionSeconds: i * 10 })
      },
      Promise.resolve(),
    )
    expect(
      read().lessons['test-lesson']?.video.assets['test-video']?.watchedAt ??
        null,
    ).not.toBeNull()
    expect(read().lessons['test-lesson']?.practice).toEqual({})
    const watched = structuredClone(read().lessons['test-lesson']?.video)
    advance(1000)
    await record({ ...sample, sequence: 9, positionSeconds: 100 })
    expect(read().lessons['test-lesson']?.video).toEqual(watched)
  })

  it.each([
    { previousDelay: 400, currentDelay: 0, delta: 1, expected: [[0, 1]] },
    { previousDelay: 0, currentDelay: 400, delta: 1.25, expected: [] },
  ])(
    'uses sample receipt time despite storage delay: %j',
    async ({ previousDelay, currentDelay, delta, expected }) => {
      const { ports, read, advance } = setup()
      const attempt = await createStartLessonUseCase(ports)('test-lesson')
      let updates = 0
      const record = createRecordVideoProgressUseCase({
        ...ports,
        repository: {
          ...ports.repository,
          update: async (change) => {
            advance(updates++ === 0 ? previousDelay : currentDelay)
            return ports.repository.update(change)
          },
        },
      })
      const sample = {
        ...attempt,
        sessionId: 'delayed-session',
        assetId: 'test-video',
        playing: true,
        seeking: false,
      }
      await record({ ...sample, sequence: 0, positionSeconds: 0 })
      // The next report arrives exactly one second after the first report.
      advance(1000 - previousDelay)
      await record({ ...sample, sequence: 1, positionSeconds: delta })
      expect(
        read().lessons['test-lesson']?.video.assets['test-video']?.ranges ?? [],
      ).toEqual(expected)
    },
  )

  it('does not turn seeking or briefly replaying the same range into watched', async () => {
    const { ports, read, advance } = setup()
    const attempt = await createStartLessonUseCase(ports)('test-lesson')
    const record = createRecordVideoProgressUseCase(ports)
    const sample = {
      ...attempt,
      sessionId: 'seek',
      assetId: 'test-video',
      playing: true,
      seeking: false,
    }
    await record({ ...sample, sequence: 0, positionSeconds: 0 })
    advance(1000)
    await record({ ...sample, sequence: 1, positionSeconds: 95 })
    advance(10000)
    await record({
      ...sample,
      sequence: 2,
      positionSeconds: 100,
      playing: false,
    })
    advance(60000)
    await record({ ...sample, sequence: 3, positionSeconds: 100 })
    expect(
      read().lessons['test-lesson']?.video.assets['test-video']?.watchedAt ??
        null,
    ).toBeNull()
    expect(
      read().lessons['test-lesson']?.video.assets['test-video']?.ranges ?? [],
    ).toEqual([])
    // A fresh controller after leaving the page establishes a new baseline.
    const revisit = createRecordVideoProgressUseCase(ports)
    await revisit({
      ...sample,
      sessionId: 'revisit',
      sequence: 0,
      positionSeconds: 95,
    })
    expect(
      read().lessons['test-lesson']?.video.assets['test-video']?.watchedAt ??
        null,
    ).toBeNull()
  })

  it('explicit reset invalidates old tokens and keeps intro state', async () => {
    const { ports, read } = setup()
    await ports.repository.update((state) => ({
      ...state,
      intro: { ...state.intro, skippedAt: 1000 },
    }))
    const attempt = await createStartLessonUseCase(ports)('test-lesson')
    await createResetProgressUseCase(ports)('test-lesson')
    await expect(createSkipLessonUseCase(ports)(attempt)).rejects.toThrow(
      'Academy command rejected:',
    )
    const next = await createStartLessonUseCase(ports)('test-lesson')
    expect(next.generation).not.toBe(attempt.generation)
    expect(read().intro.skippedAt).toBe(1000)
    await expect(
      createCompletePracticeStepUseCase(ports)({
        ...attempt,
        stepId: 'test-step',
        action: 'created-category',
        environment: 'academy-sandbox',
      }),
    ).rejects.toThrow('Academy command rejected:')
  })

  it('rejects unknown lessons and treats prerequisites as a recommended learning order', async () => {
    const { ports, lesson, read } = setup()
    const start = createStartLessonUseCase({
      ...ports,
      lessons: [
        { ...lesson, prerequisiteLessonIds: ['prior'] },
        ...ACADEMY_LESSONS,
      ],
    })
    await expect(start('unknown')).rejects.toThrow('Academy command rejected:')
    expect(read().lessons).toEqual({})
    await expect(start('test-lesson')).resolves.toMatchObject({
      lessonId: 'test-lesson',
    })
    expect(
      (
        await createGetAcademyProgressUseCase({
          ...ports,
          lessons: [{ ...lesson, prerequisiteLessonIds: ['prior'] }],
        })()
      ).lessons[0]?.prerequisitesMet,
    ).toBe(false)
  })

  it('keeps compatible achievements and requires explicit restart on changed criteria', async () => {
    const { ports, lesson, read } = setup()
    const attempt = await createStartLessonUseCase(ports)('test-lesson')
    await createCompletePracticeStepUseCase(ports)({
      ...attempt,
      stepId: 'test-step',
      action: 'created-category',
      environment: 'academy-sandbox',
    })
    const compatible = { ...ports, lessons: [{ ...lesson, contentVersion: 2 }] }
    expect(await createStartLessonUseCase(compatible)('test-lesson')).toEqual(
      attempt,
    )
    expect(read().lessons['test-lesson']?.practice['test-step']).toBe(1000)
    const changed = {
      ...ports,
      lessons: [{ ...lesson, contentVersion: 3, assessmentVersion: 2 }],
    }
    await expect(
      createStartLessonUseCase(changed)('test-lesson'),
    ).rejects.toThrow('Academy command rejected:')
    expect(read().lessons['test-lesson']?.practice['test-step']).toBe(1000)
    await createResetProgressUseCase(changed)('test-lesson')
    await createStartLessonUseCase(changed)('test-lesson')
    expect(read().lessons['test-lesson']?.assessmentVersion).toBe(2)
  })

  it('returns independent facts through a DTO and resets all lessons explicitly', async () => {
    const { ports } = setup()
    await createStartLessonUseCase(ports)('test-lesson')
    await ports.repository.update((state) => ({
      ...state,
      intro: { ...state.intro, dismissedAt: 1000 },
    }))
    const get = createGetAcademyProgressUseCase(ports)
    const before = await get()
    expect(before.summary.total).toBe(1)
    expect(before.lessons[0]).toMatchObject({
      guideViewedAt: null,
      inProgress: true,
      mastered: false,
      prerequisitesMet: true,
    })
    before.intro.dismissedAt = null
    expect((await get()).intro.dismissedAt).toBe(1000)
    await createResetProgressUseCase(ports)()
    expect((await get()).lessons[0]).toMatchObject({
      notStarted: true,
      generation: null,
    })
    expect((await get()).intro.dismissedAt).toBe(1000)
  })

  it('refuses unavailable videos and malformed playback reports', async () => {
    const { ports, lesson } = setup()
    const attempt = await createStartLessonUseCase(ports)('test-lesson')
    const command = {
      ...attempt,
      sessionId: 'session',
      sequence: 0,
      assetId: 'test-video',
      positionSeconds: 0,
      playing: true,
      seeking: false,
    }
    await expect(
      createRecordVideoProgressUseCase({
        ...ports,
        lessons: [
          {
            ...lesson,
            assets: lesson.assets.map((asset) => ({
              ...asset,
              status: 'planned',
            })),
          },
        ],
      })(command),
    ).rejects.toThrow('Academy command rejected:')
    await expect(
      createRecordVideoProgressUseCase(ports)({
        ...command,
        positionSeconds: Number.NaN,
      }),
    ).rejects.toThrow('Academy command rejected:')
    await expect(
      createRecordVideoProgressUseCase(ports)({ ...command, sequence: -1 }),
    ).rejects.toThrow('Academy command rejected:')
  })
})
