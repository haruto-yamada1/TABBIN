import type {
  AcademyPorts,
  LessonAttempt,
} from '@/contexts/academy/application/ports/AcademyPorts'
import {
  currentAttempt,
  findLesson,
} from '@/contexts/academy/application/services/AcademyProgressService'

export const createSkipLessonUseCase =
  (ports: AcademyPorts) =>
  async (attempt: LessonAttempt): Promise<void> => {
    const lesson = findLesson(ports, attempt.lessonId)
    await ports.repository.update((state) => {
      currentAttempt(state, lesson, attempt).skippedAt ??= ports.now()
      return state
    })
  }
