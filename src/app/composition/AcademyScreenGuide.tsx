import { createAcademyUseCases } from '@/app/composition/createAcademyUseCases'
import { AcademyScreenGuide as ScreenGuideView } from '@/contexts/academy/presentation/AcademyScreenGuide'
import type { ScreenGuideUseCases } from '@/contexts/academy/presentation/useScreenGuideController'

const productionUseCases = createAcademyUseCases()
/** 既存routeから利用する本番配線。Viewは依存を注入する。 */
export const AcademyScreenGuide = ({
  lessonId,
  useCases = productionUseCases,
}: {
  lessonId: string
  useCases?: ScreenGuideUseCases
}) => <ScreenGuideView lessonId={lessonId} useCases={useCases} />
