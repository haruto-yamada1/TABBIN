import { describe, expect, it } from 'vitest'

import { validateCoverage } from './coverage.ts'
import type { CoverageShape } from './types.ts'

const baseline: CoverageShape = {
  include: ['src/**/*.{ts,tsx}'],
  exclude: [],
  thresholds: {
    statements: 90,
    branches: 85,
    functions: 90,
    lines: 90,
  },
}

const domainFile = 'src/contexts/example/domain/example.ts'

const codes = (coverage: CoverageShape, files: readonly string[]) =>
  validateCoverage(coverage, files, files).map((issue) => issue.code)

describe('coverage policy diagnostics', () => {
  it('detects a global floor below the recorded value', () => {
    expect(
      codes(
        {
          ...baseline,
          thresholds: { ...baseline.thresholds, branches: 84 },
        },
        [domainFile],
      ),
    ).toContain('coverage-floor')
  })

  it('detects missing per-glob floors and empty globs', () => {
    expect(codes(baseline, [domainFile])).toEqual(
      expect.arrayContaining(['coverage-floor', 'coverage-empty-glob']),
    )
  })

  it('rejects a threshold with an unknown owner prefix', () => {
    expect(
      codes(
        {
          ...baseline,
          thresholds: {
            ...baseline.thresholds,
            'other/**': { statements: 90 },
          },
        },
        [domainFile],
      ),
    ).toContain('coverage-owner')
  })

  it('rejects the disappearance of the explicit denominator', () => {
    expect(codes({ ...baseline, include: [] }, [domainFile])).toContain(
      'coverage-include',
    )
  })

  it('rejects unclassified and dead exclusions', () => {
    expect(
      codes({ ...baseline, exclude: ['other/**'] }, [domainFile]),
    ).toEqual(
      expect.arrayContaining(['coverage-exclusion', 'coverage-dead-exclusion']),
    )
  })

  it('rejects an exclusion that hides Context production code', () => {
    expect(
      codes({ ...baseline, exclude: ['src/contexts/**'] }, [domainFile]),
    ).toContain('coverage-context-excluded')
  })

  it('rejects removing the entire Context inventory', () => {
    expect(codes(baseline, [])).toContain('coverage-context-empty')
  })
})
