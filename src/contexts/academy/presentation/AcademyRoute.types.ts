import type { AcademyUseCases } from '@/contexts/academy/application/ports/AcademyUseCases'
import type { Course, Lesson } from '@/contexts/academy/application/dto/AcademyCatalogView'

export type AcademyUiUseCases = Pick<
  AcademyUseCases,
  'getProgress' | 'startLesson' | 'skipLesson' | 'recordVideoProgress'
>
export type AcademyRouteProps = {
  useCases?: AcademyUiUseCases
  lessons?: readonly Lesson[]
  courses?: readonly Course[]
}
