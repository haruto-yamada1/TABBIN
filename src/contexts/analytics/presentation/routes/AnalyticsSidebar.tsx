import { useCallback, useState } from 'react'
import type { ChangeEvent } from 'react'

import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type {
  AnalyticsQuery,
  SavedAnalyticsView,
} from '@/contexts/analytics/application/queries/analyticsPresentationQuery'
import { isCollectionScopedGroupBy } from '@/contexts/analytics/presentation/lib/analytics'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { cn } from '@/lib/utils'

import {
  FIT_SCROLL_CONTENT_CLASS,
  parseChartType,
  parseCollectionType,
  parseGroupBy,
  parseMetric,
} from './analyticsRoute.helpers'
import type { ViewNameValidationError } from './analyticsRoute.helpers'

type AnalyticsSidebarProps = {
  query: AnalyticsQuery
  viewName: string
  viewNameError: ViewNameValidationError | null
  savedViews: SavedAnalyticsView[]
  analyticsGroupByOptions: readonly {
    label: string
    value: AnalyticsQuery['groupBy']
  }[]
  analyticsChartTypeOptions: readonly {
    label: string
    value: AnalyticsQuery['chartType']
  }[]
  onApplyQuery: (query: AnalyticsQuery, viewName?: string) => void
  onViewNameChange: (value: string) => void
  onSaveView: () => void
  onDeleteView: (viewId: string) => void
  onResetQuery: () => void
}

const ViewNameField = ({
  onViewNameChange,
  t,
  viewName,
  viewNameError,
}: {
  onViewNameChange: (value: string) => void
  t: (key: string, fallback?: string, values?: Record<string, string>) => string
  viewName: string
  viewNameError: ViewNameValidationError | null
}) => {
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      onViewNameChange(event.target.value)
    },
    [onViewNameChange],
  )

  return (
    <Field className='gap-1.5' data-invalid={viewNameError !== null}>
      <FieldLabel className='text-sm' htmlFor='analytics-view-name'>
        {t('analytics.viewName')}
      </FieldLabel>
      <Input
        aria-label={t('analytics.viewName')}
        aria-describedby={
          viewNameError ? 'analytics-view-name-error' : undefined
        }
        aria-invalid={viewNameError !== null}
        className='rounded-xl bg-background'
        id='analytics-view-name'
        onChange={handleChange}
        value={viewName}
      />
      {viewNameError ? (
        <FieldError id='analytics-view-name-error'>
          {viewNameError === 'required'
            ? t('analytics.viewNameRequired')
            : t('analytics.viewNameDuplicate')}
        </FieldError>
      ) : null}
    </Field>
  )
}

const GroupBySelector = ({
  analyticsGroupByOptions,
  onApplyQuery,
  query,
  t,
}: {
  analyticsGroupByOptions: readonly {
    label: string
    value: AnalyticsQuery['groupBy']
  }[]
  onApplyQuery: (query: AnalyticsQuery, viewName?: string) => void
  query: AnalyticsQuery
  t: (key: string, fallback?: string, values?: Record<string, string>) => string
}) => {
  const handleChange = useCallback(
    (value: string) => {
      const groupBy = parseGroupBy(value)
      onApplyQuery({
        ...query,
        groupBy,
        ...(isCollectionScopedGroupBy(groupBy)
          ? { metric: 'membership-added' }
          : {}),
      })
    },
    [onApplyQuery, query],
  )

  return (
    <div className='grid gap-1.5'>
      <Label className='text-sm' htmlFor='analytics-group-by'>
        {t('analytics.groupByLabel')}
      </Label>
      <Select onValueChange={handleChange} value={query.groupBy}>
        <SelectTrigger
          aria-label={t('analytics.groupByLabel')}
          className='rounded-xl bg-background'
          id='analytics-group-by'
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {analyticsGroupByOptions.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

const MetricSelector = ({
  onApplyQuery,
  query,
  t,
}: {
  onApplyQuery: (query: AnalyticsQuery, viewName?: string) => void
  query: AnalyticsQuery
  t: (key: string, fallback?: string, values?: Record<string, string>) => string
}) => {
  const handleChange = useCallback(
    (value: string) => {
      onApplyQuery({ ...query, metric: parseMetric(value) })
    },
    [onApplyQuery, query],
  )

  return (
    <div className='grid gap-1.5'>
      <Label className='text-sm' htmlFor='analytics-metric'>
        {t('analytics.metricLabel')}
      </Label>
      <Select
        onValueChange={handleChange}
        value={query.metric ?? 'first-saved'}
      >
        <SelectTrigger
          aria-label={t('analytics.metricLabel')}
          className='rounded-xl bg-background'
          id='analytics-metric'
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value='first-saved'>
            {t('analytics.metric.firstSaved')}
          </SelectItem>
          <SelectItem value='last-saved'>
            {t('analytics.metric.lastSaved')}
          </SelectItem>
          <SelectItem value='membership-added'>
            {t('analytics.metric.membershipAdded')}
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}

const CollectionTypeSelector = ({
  onApplyQuery,
  query,
  t,
}: {
  onApplyQuery: (query: AnalyticsQuery, viewName?: string) => void
  query: AnalyticsQuery
  t: (key: string, fallback?: string, values?: Record<string, string>) => string
}) => {
  const handleChange = useCallback(
    (value: string) => {
      onApplyQuery({ ...query, collectionType: parseCollectionType(value) })
    },
    [onApplyQuery, query],
  )

  if (query.metric !== 'membership-added') {
    return null
  }

  return (
    <div className='grid gap-1.5'>
      <Label className='text-sm' htmlFor='analytics-collection-type'>
        {t('analytics.collectionTypeLabel')}
      </Label>
      <Select
        onValueChange={handleChange}
        value={query.collectionType ?? 'all'}
      >
        <SelectTrigger
          aria-label={t('analytics.collectionTypeLabel')}
          className='rounded-xl bg-background'
          id='analytics-collection-type'
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value='all'>
            {t('analytics.collectionType.all')}
          </SelectItem>
          <SelectItem value='domain'>
            {t('analytics.collectionType.domain')}
          </SelectItem>
          <SelectItem value='custom'>
            {t('analytics.collectionType.custom')}
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}

const ChartTypeSelector = ({
  analyticsChartTypeOptions,
  onApplyQuery,
  query,
  t,
}: {
  analyticsChartTypeOptions: readonly {
    label: string
    value: AnalyticsQuery['chartType']
  }[]
  onApplyQuery: (query: AnalyticsQuery, viewName?: string) => void
  query: AnalyticsQuery
  t: (key: string, fallback?: string, values?: Record<string, string>) => string
}) => {
  const handleChange = useCallback(
    (value: string) => {
      onApplyQuery({
        ...query,
        chartType: parseChartType(value),
      })
    },
    [onApplyQuery, query],
  )

  return (
    <div className='grid gap-1.5'>
      <Label className='text-sm' htmlFor='analytics-chart-type'>
        {t('analytics.chartTypeLabel')}
      </Label>
      <Select onValueChange={handleChange} value={query.chartType}>
        <SelectTrigger
          aria-label={t('analytics.chartTypeLabel')}
          className='rounded-xl bg-background'
          id='analytics-chart-type'
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {analyticsChartTypeOptions.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

const LimitInput = ({
  onApplyQuery,
  query,
  t,
}: {
  onApplyQuery: (query: AnalyticsQuery, viewName?: string) => void
  query: AnalyticsQuery
  t: (key: string, fallback?: string, values?: Record<string, string>) => string
}) => {
  // 打ち直しのために欄を空にしている間は、条件を変えずに空のまま表示する。
  const [isCleared, setIsCleared] = useState(false)
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const { value } = event.target
      setIsCleared(value === '')
      if (value === '') {
        return
      }
      onApplyQuery({
        ...query,
        limit: Math.max(1, Number(value) || 1),
      })
    },
    [onApplyQuery, query],
  )
  const handleBlur = useCallback(() => {
    setIsCleared(false)
  }, [])

  return (
    <div className='grid gap-1.5'>
      <Label className='text-sm' htmlFor='analytics-limit'>
        {t('analytics.limitLabel')}
      </Label>
      <Input
        aria-label={t('analytics.limitLabel')}
        className='rounded-xl bg-background'
        id='analytics-limit'
        min={1}
        onBlur={handleBlur}
        onChange={handleChange}
        type='number'
        value={isCleared ? '' : query.limit}
      />
    </div>
  )
}

const SavedViewCard = ({
  onApplyQuery,
  onDeleteView,
  t,
  view,
}: {
  onApplyQuery: (query: AnalyticsQuery, viewName?: string) => void
  onDeleteView: (viewId: string) => void
  t: (key: string, fallback?: string, values?: Record<string, string>) => string
  view: SavedAnalyticsView
}) => {
  const handleApplyView = useCallback(() => {
    onApplyQuery(view.query, view.name)
  }, [onApplyQuery, view])

  const handleDeleteViewAction = useCallback(() => {
    onDeleteView(view.id)
  }, [onDeleteView, view.id])

  return (
    <div className='border-b border-border pb-2 last:border-b-0 last:pb-0'>
      <div className='flex items-center justify-between gap-2'>
        <Button
          className='h-auto min-h-9 min-w-0 flex-1 justify-start px-0 text-left whitespace-normal hover:bg-transparent'
          onClick={handleApplyView}
          type='button'
          variant='ghost'
        >
          <span className='min-w-0 text-sm font-medium wrap-anywhere'>
            {view.name}
          </span>
        </Button>
        <Button
          aria-label={t('analytics.deleteViewAria', undefined, {
            name: view.name,
          })}
          onClick={handleDeleteViewAction}
          size='sm'
          type='button'
          variant='outline'
          className='cursor-pointer rounded-lg'
        >
          {t('common.delete')}
        </Button>
      </div>
    </div>
  )
}

const SavedViewsCard = ({
  onApplyQuery,
  onDeleteView,
  savedViews,
  t,
}: {
  onApplyQuery: (query: AnalyticsQuery, viewName?: string) => void
  onDeleteView: (viewId: string) => void
  savedViews: SavedAnalyticsView[]
  t: (key: string, fallback?: string, values?: Record<string, string>) => string
}) => (
  <Card className='rounded-xl border-border p-4 shadow-none'>
    <CardHeader className='gap-1 p-0'>
      <CardTitle className='text-base'>
        {t('analytics.savedViewsTitle')}
      </CardTitle>
      <CardDescription>{t('analytics.savedViewsDescription')}</CardDescription>
    </CardHeader>
    <CardContent className='mt-3 p-0'>
      {savedViews.length === 0 ? (
        <p className='text-sm text-muted-foreground'>
          {t('analytics.savedViewsEmpty')}
        </p>
      ) : (
        <div className='space-y-2'>
          {savedViews.map((view) => (
            <SavedViewCard
              key={view.id}
              onApplyQuery={onApplyQuery}
              onDeleteView={onDeleteView}
              t={t}
              view={view}
            />
          ))}
        </div>
      )}
    </CardContent>
  </Card>
)

export const AnalyticsSidebar = ({
  query,
  viewName,
  viewNameError,
  savedViews,
  analyticsGroupByOptions,
  analyticsChartTypeOptions,
  onApplyQuery,
  onViewNameChange,
  onSaveView,
  onDeleteView,
  onResetQuery,
}: AnalyticsSidebarProps) => {
  const { t } = useI18n()

  return (
    <aside
      className='min-h-0 min-w-0 lg:h-full'
      data-testid='analytics-sidebar-pane-container'
    >
      <ScrollArea
        className={cn(
          'h-full overflow-y-auto overscroll-contain',
          FIT_SCROLL_CONTENT_CLASS,
        )}
        data-testid='analytics-sidebar-pane'
      >
        <div className='space-y-3 lg:pr-3'>
          <Card className='rounded-xl border-border p-4 shadow-none'>
            <CardHeader className='gap-1 p-0'>
              <CardTitle className='text-base'>
                {t('analytics.conditionsTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className='mt-3 grid gap-2.5 p-0'>
              <ViewNameField
                onViewNameChange={onViewNameChange}
                t={t}
                viewName={viewName}
                viewNameError={viewNameError}
              />
              <GroupBySelector
                analyticsGroupByOptions={analyticsGroupByOptions}
                onApplyQuery={onApplyQuery}
                query={query}
                t={t}
              />
              <MetricSelector onApplyQuery={onApplyQuery} query={query} t={t} />
              <CollectionTypeSelector
                onApplyQuery={onApplyQuery}
                query={query}
                t={t}
              />
              <ChartTypeSelector
                analyticsChartTypeOptions={analyticsChartTypeOptions}
                onApplyQuery={onApplyQuery}
                query={query}
                t={t}
              />
              <LimitInput onApplyQuery={onApplyQuery} query={query} t={t} />
            </CardContent>
            <div
              className='mt-3 grid grid-cols-2 gap-2'
              data-testid='analytics-action-button-row'
            >
              <Button
                className='w-full cursor-pointer rounded-xl'
                onClick={onSaveView}
                type='button'
              >
                {t('analytics.saveView')}
              </Button>
              <Button
                className='w-full cursor-pointer rounded-xl'
                onClick={onResetQuery}
                type='button'
                variant='outline'
              >
                {t('common.reset')}
              </Button>
            </div>
          </Card>

          <SavedViewsCard
            onApplyQuery={onApplyQuery}
            onDeleteView={onDeleteView}
            savedViews={savedViews}
            t={t}
          />
        </div>
      </ScrollArea>
    </aside>
  )
}
