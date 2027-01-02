import { lazy, Suspense } from 'react'
import { Outlet, useLocation } from 'react-router-dom'

import { exportRenderRecoveryBackup } from '@/app/composition/renderRecoveryExport'
import { Toaster } from '@/components/ui/sonner'
import { hasAcademyScreenGuide } from '@/contexts/academy/public-api'
import { DocumentTitleSync } from '@/features/i18n/components/DocumentTitleSync'
import { resolveTitlePageKeyFromPathname } from '@/features/i18n/lib/title'
import { ExtensionPageShell } from '@/features/navigation/components/ExtensionPageShell'
import { RenderErrorBoundary } from '@/lib/react/RenderErrorBoundary'

const ScreenGuide = lazy(async () =>
  import('@/app/composition/AcademyScreenGuide').then(
    ({ AcademyScreenGuide }) => ({ default: AcademyScreenGuide }),
  ),
)

// 画面下部に常設の操作がない画面は通知を下に出す。それ以外は上に出し、
// AI チャット専用ページの入力欄と送信ボタンを通知で隠さない。
const BOTTOM_TOAST_PATHS = new Set(['/saved-tabs', '/analytics'])

export const AppLayout = () => {
  const location = useLocation()
  const guide = new URLSearchParams(location.search).get('guide')
  const guideLesson =
    location.pathname === '/saved-tabs' && guide && hasAcademyScreenGuide(guide)
      ? guide
      : null
  const titlePage = resolveTitlePageKeyFromPathname(location.pathname)

  return (
    <ExtensionPageShell pathname={location.pathname} search={location.search}>
      <DocumentTitleSync page={titlePage} />
      {/* app.html の通知表示はここの1つだけ。画面側には置かない (二重表示になる)。 */}
      <Toaster
        position={
          BOTTOM_TOAST_PATHS.has(location.pathname)
            ? 'bottom-right'
            : 'top-right'
        }
      />
      {guideLesson ? (
        <RenderErrorBoundary key={guideLesson} fallback={null}>
          <Suspense fallback={null}>
            <ScreenGuide lessonId={guideLesson} />
          </Suspense>
        </RenderErrorBoundary>
      ) : null}
      <div
        className='flex min-h-0 flex-1 flex-col overflow-hidden'
        data-testid='app-layout'
      >
        <RenderErrorBoundary
          key={location.pathname}
          onExport={exportRenderRecoveryBackup}
        >
          <Outlet />
        </RenderErrorBoundary>
      </div>
    </ExtensionPageShell>
  )
}
