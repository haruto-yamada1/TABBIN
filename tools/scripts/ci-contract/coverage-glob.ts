import { matchesGlob } from 'node:path'

import { createFilter } from 'vite'

export { matchesGlob }

export const matchesAny = (
  file: string,
  patterns: readonly string[],
): boolean => patterns.some((pattern) => matchesGlob(file, pattern))

// Match Vitest's coverage excludes with Vite's dot:true Picomatch filter.
export const createCoverageExclusionMatcher = (patterns: readonly string[]) =>
  patterns.length
    ? createFilter(patterns, undefined, { resolve: false })
    : () => false
