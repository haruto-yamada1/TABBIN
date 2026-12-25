import { createAcademyUseCases } from '@/app/composition/createAcademyUseCases'
import { AcademyRoute as AcademyRouteView } from '@/contexts/academy/presentation/AcademyRoute'
import type { AcademyRouteProps } from '@/contexts/academy/presentation/AcademyRoute.types'

export type {
  AcademyRouteProps,
  AcademyUiUseCases,
} from '@/contexts/academy/presentation/AcademyRoute.types'

const productionUseCases = createAcademyUseCases()

/** 既存 route の組み立て入口。Context の画面は注入済み UseCase のみ利用する。 */
export const AcademyRoute = ({
  useCases = productionUseCases,
  ...props
}: AcademyRouteProps) => <AcademyRouteView {...props} useCases={useCases} />
