import { useCallback } from 'react'

import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import type {
  SavedTabsInsightRecord,
  AnalyticsHealth,
} from '@/contexts/analytics/application/queries/analyticsPresentationQuery'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import {
  getAppEntryHref,
  getSavedTabsHrefForMode,
} from '@/features/navigation/lib/pageNavigation'

const PERCENTAGE_MULTIPLIER = 100
const HALF_SHARE = 1 / 2
const percent = (count: number, total: number) =>
  `${Math.round(total === 0 ? 0 : (count / total) * PERCENTAGE_MULTIPLIER)}%`

type ReviewHealth = (records: SavedTabsInsightRecord[], label: string) => void

const ReviewHealthButton = ({
  records,
  label,
  onReview,
}: {
  records: SavedTabsInsightRecord[]
  label: string
  onReview: ReviewHealth
}) => {
  const handleClick = useCallback(() => {
    onReview(records, label)
  }, [records, label, onReview])
  return (
    <Button
      aria-label={label}
      type='button'
      variant='outline'
      size='sm'
      className='h-auto min-h-8 max-w-full py-1 text-left wrap-anywhere whitespace-normal'
      onClick={handleClick}
    >
      {label} ({records.length})
    </Button>
  )
}

const HealthMetric = ({
  countLabel,
  label,
  value,
}: {
  countLabel: string
  label: string
  value: string
}) => (
  <div className='flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-border pb-2'>
    <dt className='min-w-0 text-sm text-muted-foreground'>{label}</dt>
    <dd className='flex shrink-0 items-baseline gap-2'>
      <span className='text-xl font-semibold tabular-nums'>{value}</span>
      <span className='text-xs text-muted-foreground'>{countLabel}</span>
    </dd>
  </div>
)

export const AnalyticsHealthPanel = ({
  health,
  onReview,
}: {
  health: AnalyticsHealth
  onReview: (records: SavedTabsInsightRecord[], label: string) => void
}) => {
  const { t } = useI18n()
  const largestCategory = health.categories[0]
  const metrics = [
    {
      key: 'uncategorized',
      value: percent(health.uncategorized.length, health.total),
      count: health.uncategorized.length,
    },
    {
      key: 'concentration',
      value: percent(health.concentration, 1),
      count: health.categories[0]?.records.length ?? 0,
    },
  ]
  const suggestions = [
    {
      key: 'uncategorized',
      records: health.uncategorized,
      label: t('analytics.health.reviewUncategorized'),
    },
    {
      key: 'stale',
      records: health.stale,
      label: t('analytics.health.reviewOld'),
    },
  ]
  return (
    <section aria-label={t('analytics.health.title')}>
      <Card className='mb-4 flex flex-col gap-3 rounded-xl p-4 shadow-none'>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <div>
            <h2 className='text-base font-semibold'>
              {t('analytics.health.title')}
            </h2>
            <p className='text-sm text-muted-foreground'>
              {t('analytics.health.scope', undefined, {
                count: String(health.total),
              })}
            </p>
          </div>
          <output
            aria-label={t('analytics.health.score')}
            className='text-3xl font-semibold tabular-nums'
          >
            {health.score === null ? '—' : `${health.score} / 100`}
          </output>
        </div>
        {health.total === 0 ? (
          <p>{t('analytics.health.empty')}</p>
        ) : (
          <>
            <dl className='grid gap-x-4 gap-y-2 sm:grid-cols-2'>
              {metrics.map((metric) => (
                <HealthMetric
                  key={metric.key}
                  countLabel={t('analytics.health.count', undefined, {
                    count: String(metric.count),
                  })}
                  label={t(`analytics.health.${metric.key}`)}
                  value={metric.value}
                />
              ))}
            </dl>
            <div className='flex flex-wrap gap-2'>
              {largestCategory && health.concentration > HALF_SHARE ? (
                <ReviewHealthButton
                  records={largestCategory.records}
                  label={t('analytics.health.reviewLargest', undefined, {
                    mode: t(`analytics.health.mode.${largestCategory.kind}`),
                    name: largestCategory.label,
                  })}
                  onReview={onReview}
                />
              ) : null}
              {suggestions
                .filter((item) => item.records.length > 0)
                .map((item) => (
                  <ReviewHealthButton
                    key={item.key}
                    records={item.records}
                    label={item.label}
                    onReview={onReview}
                  />
                ))}
            </div>
            <ul className='space-y-2 text-sm'>
              {health.uncategorizedDomains.map((item) => (
                <li
                  key={item.label}
                  className='flex flex-wrap items-center justify-between gap-2'
                >
                  <span className='min-w-0 wrap-anywhere'>
                    {t('analytics.health.domainSuggestion', undefined, {
                      name: item.label,
                      count: String(item.records.length),
                    })}
                  </span>
                  <ReviewHealthButton
                    records={item.records}
                    label={t('analytics.health.reviewDomain', undefined, {
                      name: item.label,
                    })}
                    onReview={onReview}
                  />
                </li>
              ))}
              {health.growingCategories.map((item) => (
                <li
                  key={`${item.kind}:${item.label}`}
                  className='flex flex-wrap items-center justify-between gap-2'
                >
                  <span className='min-w-0 wrap-anywhere'>
                    {t('analytics.health.growthSuggestion', undefined, {
                      mode: t(`analytics.health.mode.${item.kind}`),
                      name: item.label,
                      count: String(item.records.length),
                    })}
                  </span>
                  <ReviewHealthButton
                    records={item.records}
                    label={t('analytics.health.reviewCategory', undefined, {
                      name: item.label,
                    })}
                    onReview={onReview}
                  />
                </li>
              ))}
            </ul>
            <p className='text-xs text-muted-foreground'>
              {t('analytics.health.oldBasis', undefined, {
                count: String(health.knownLastSaved),
                total: String(health.total),
              })}
            </p>
            <details className='text-sm'>
              <summary className='cursor-pointer'>
                {t('analytics.health.explanation')}
              </summary>
              <p className='mt-2 text-muted-foreground'>
                {t('analytics.health.formula')}
              </p>
              <p className='mt-2 text-muted-foreground'>
                {t('analytics.health.definitions')}
              </p>
            </details>
          </>
        )}
        <p className='text-xs text-muted-foreground'>
          {t('analytics.health.noHistory')}
        </p>
        <a
          className='text-sm text-primary underline underline-offset-4'
          href={getAppEntryHref(getSavedTabsHrefForMode('domain'))}
        >
          {t('analytics.health.organize')}
        </a>
      </Card>
    </section>
  )
}
