import type {
  Course,
  Lesson,
} from '@/contexts/academy/application/dto/AcademyCatalogView'
import type { AcademyUseCases } from '@/contexts/academy/application/ports/AcademyUseCases'

export type AcademyUiUseCases = Pick<
  AcademyUseCases,
  'getProgress' | 'startLesson' | 'skipLesson' | 'recordVideoProgress'
>
export type AcademyRouteProps = {
  useCases?: AcademyUiUseCases
  lessons?: readonly Lesson[]
  courses?: readonly Course[]
}
