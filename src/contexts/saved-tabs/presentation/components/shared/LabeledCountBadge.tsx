type LabeledCountBadgeProps = {
  count: number
  label: string
}

/**
 * 件数バッジ。数字だけでは何の件数か判別できないため、
 * ラベルと件数を常に一緒に表示する (issue #1134)。
 */
export const LabeledCountBadge = ({ count, label }: LabeledCountBadgeProps) => (
  <span className='inline-flex items-baseline rounded-sm bg-secondary px-1 py-0.5 text-xs font-medium whitespace-nowrap text-secondary-foreground tabular-nums sm:px-1.5'>
    {label} {count}
  </span>
)
