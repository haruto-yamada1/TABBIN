import type {
  Course,
  Lesson,
} from '@/contexts/academy/application/dto/AcademyCatalogViewDto'
import type { AcademyUseCases } from '@/contexts/academy/application/ports/AcademyUseCasesPort'

export type AcademyUiUseCases = Pick<
  AcademyUseCases,
  'getProgress' | 'startLesson' | 'skipLesson' | 'recordVideoProgress'
>
export type AcademyRouteProps = {
  useCases?: AcademyUiUseCases
  lessons?: readonly Lesson[]
  courses?: readonly Course[]
}
