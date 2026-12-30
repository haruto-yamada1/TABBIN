import { useDomainCard } from './DomainCardContext'

/**
 * DomainCard の sticky ヘッダーラッパー
 * 親カテゴリの有無に応じて sticky 位置を動的に設定する
 * @param props children
 */
export const DomainCardHeader = ({
  children,
}: {
  children: React.ReactNode
}) => {
  const { categoryId } = useDomainCard()

  // 親カテゴリの有無に応じてsticky位置を動的に設定
  const stickyTop = categoryId ? 'top-8' : 'top-6'

  return (
    <div className={`sticky ${stickyTop} @container z-40 w-full bg-card py-2`}>
      <div className='flex w-full flex-wrap items-center gap-x-2 gap-y-1.5 px-2 sm:px-3'>
        {children}
      </div>
    </div>
  )
}
