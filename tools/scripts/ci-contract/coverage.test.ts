import { describe, expect, it } from 'vitest'

import { validateCoverage } from './coverage.ts'
import type { CoverageShape } from './types.ts'

const globalThresholds = {
  statements: 90,
  branches: 85,
  functions: 90,
  lines: 90,
}

// 他の閾値違反でグローバル閾値の検証漏れを隠さないための独立fixture。
const baseline: CoverageShape = {
  include: ['src/**/*.{ts,tsx}'],
  exclude: [],
  thresholds: {
    ...globalThresholds,
    'src/lib/storage/**': {
      statements: 95,
      branches: 88,
      functions: 90,
      lines: 95,
    },
    'src/lib/background/**': {
      statements: 95,
      branches: 90,
      functions: 95,
      lines: 95,
    },
    'src/features/options/lib/import-export/**': {
      statements: 95,
      branches: 90,
      functions: 95,
      lines: 95,
    },
    'src/features/ai-chat/lib/**': {
      statements: 95,
      branches: 85,
      functions: 95,
      lines: 95,
    },
    'src/features/i18n/**': {
      statements: 90,
      branches: 75,
      functions: 95,
      lines: 90,
    },
    'src/contexts/saved-tabs/domain/**': {
      statements: 92,
      branches: 85,
      functions: 95,
      lines: 92,
    },
    'src/contexts/saved-tabs/application/**': {
      statements: 93,
      branches: 86,
      functions: 94,
      lines: 93,
    },
    'src/contexts/saved-tabs/infrastructure/persistence/**': {
      statements: 87,
      branches: 86,
      functions: 89,
      lines: 87,
    },
    'src/contexts/saved-tabs/presentation/**': {
      statements: 87,
      branches: 79,
      functions: 87,
      lines: 87,
    },
  },
}

const globalBranchesDiagnostic = {
  code: 'coverage-floor',
  path: 'vitest.ci.config.ts',
  message: 'global branches must be at least 85',
}

const domainFile = 'src/contexts/example/domain/example.ts'

const codes = (coverage: CoverageShape, files: readonly string[]) =>
  validateCoverage(coverage, files, files).map((issue) => issue.code)

const floorDiagnostics = (coverage: CoverageShape) =>
  validateCoverage(coverage, [domainFile], [domainFile]).filter(
    (issue) => issue.code === 'coverage-floor',
  )

describe('coverage policy diagnostics', () => {
  it('detects only the global branch floor below the recorded value', () => {
    expect(
      floorDiagnostics({
        ...baseline,
        thresholds: { ...baseline.thresholds, branches: 84 },
      }),
    ).toEqual([globalBranchesDiagnostic])
  })

  it('accepts the exact global branch floor', () => {
    expect(floorDiagnostics(baseline)).toEqual([])
  })

  it('detects missing per-glob floors and empty policies', () => {
    const coverage = { ...baseline, thresholds: globalThresholds }
    expect(codes(coverage, [domainFile, 'src/lib/storage/a.ts'])).toEqual(
      expect.arrayContaining([
        'coverage-policy-uncovered',
        'coverage-policy-empty',
      ]),
    )
  })

  it('rejects a threshold glob that belongs to no policy', () => {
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
    ).toContain('coverage-policy-unknown-glob')
  })

  it('rejects a threshold glob without a slash that belongs to no policy', () => {
    expect(
      codes(
        {
          ...baseline,
          thresholds: {
            ...baseline.thresholds,
            '**': { statements: 90 },
          },
        },
        [domainFile],
      ),
    ).toContain('coverage-policy-unknown-glob')
  })

  it('rejects the disappearance of the explicit denominator', () => {
    expect(codes({ ...baseline, include: [] }, [domainFile])).toContain(
      'coverage-include',
    )
  })

  it('rejects unclassified and dead exclusions', () => {
    expect(codes({ ...baseline, exclude: ['other/**'] }, [domainFile])).toEqual(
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
