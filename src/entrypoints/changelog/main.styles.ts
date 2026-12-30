export const getChangelogFeatureClassName = (highlight?: boolean): string =>
  `text-sm leading-6 sm:text-base ${highlight ? 'font-medium text-primary' : 'text-foreground'}`
