import { describe, expect, it } from 'vitest'

import { classifyProductionFile } from './coverage-policy.ts'
import { validateCoverage } from './coverage.ts'
import type { CoverageShape } from './types.ts'

const thresholds = {
  statements: 90,
  branches: 85,
  functions: 90,
  lines: 90,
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
}

const exclude = [
  '**/.worktrees/**',
  'e2e/**',
  '.storybook/**',
  '**/*.stories.ts',
  '**/*.stories.tsx',
  '**/*.fixture.ts',
  '**/*.fixture.tsx',
  '**/*.css',
  'src/components/ui/**',
  'src/components/ai-elements/**',
  'src/components/ModeToggle.tsx',
  'src/components/ThemeProvider.tsx',
  'src/entrypoints/options/main.tsx',
  'src/lib/storybook/**',
]

const baseProduction = [
  'src/lib/storage/a.ts',
  'src/lib/background/a.ts',
  'src/features/options/lib/import-export/a.ts',
  'src/features/ai-chat/lib/conversation-search.ts',
  'src/features/i18n/a.ts',
  'src/contexts/saved-tabs/domain/a.ts',
  'src/contexts/saved-tabs/application/a.ts',
  'src/contexts/saved-tabs/infrastructure/persistence/a.ts',
  'src/contexts/saved-tabs/presentation/a.ts',
]

const exclusionTargets = [
  'e2e/a.ts',
  '.storybook/a.ts',
  'src/components/ui/a.tsx',
  'src/components/ai-elements/a.tsx',
  'src/components/ModeToggle.tsx',
  'src/components/ThemeProvider.tsx',
  'src/entrypoints/options/main.tsx',
  'src/lib/storybook/a.ts',
]

const coverage: CoverageShape = {
  include: ['src/**/*.{ts,tsx}'],
  exclude,
  thresholds,
}

const diagnosticsFor = (shape: CoverageShape, production: readonly string[]) =>
  validateCoverage(shape, production, [...production, ...exclusionTargets])

const codesFor = (shape: CoverageShape, production: readonly string[]) =>
  diagnosticsFor(shape, production).map((issue) => issue.code)

describe('coverage policy inheritance (#1212)', () => {
  it('accepts the current tree shape with every policy applied', () => {
    expect(diagnosticsFor(coverage, baseProduction)).toEqual([])
  })

  it('fails when part of ai-chat moves to the Context without its policy', () => {
    const production = [
      ...baseProduction,
      'src/contexts/ai-chat/application/conversation-history.ts',
    ]
    const found = diagnosticsFor(coverage, production).filter(
      (issue) => issue.code === 'coverage-policy-uncovered',
    )
    expect(found).toEqual([
      {
        code: 'coverage-policy-uncovered',
        path: 'vitest.ci.config.ts',
        message:
          'policy background pattern src/contexts/ai-chat/** has files but no threshold entry',
      },
      {
        code: 'coverage-policy-uncovered',
        path: 'vitest.ci.config.ts',
        message:
          'policy ai-chat pattern src/contexts/ai-chat/** has files but no threshold entry',
      },
    ])
  })

  it('passes the same partial migration once the Context glob inherits the floor', () => {
    const production = [
      ...baseProduction,
      'src/contexts/ai-chat/application/conversation-history.ts',
    ]
    const shape: CoverageShape = {
      ...coverage,
      thresholds: {
        ...thresholds,
        'src/contexts/ai-chat/**': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
      },
    }
    expect(diagnosticsFor(shape, production)).toEqual([])
  })

  it('allows removing the legacy glob after a full migration keeps the policy', () => {
    const production = [
      ...baseProduction.filter(
        (file) => file !== 'src/features/ai-chat/lib/conversation-search.ts',
      ),
      'src/contexts/ai-chat/application/conversation-history.ts',
    ]
    const { 'src/features/ai-chat/lib/**': _legacy, ...rest } = thresholds
    const shape: CoverageShape = {
      ...coverage,
      thresholds: {
        ...rest,
        'src/contexts/ai-chat/**': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
      },
    }
    expect(diagnosticsFor(shape, production)).toEqual([])
  })

  it('fails when part of background moves to extension-runtime without its policy', () => {
    const production = [
      ...baseProduction,
      'src/contexts/extension-runtime/application/a.ts',
    ]
    const found = diagnosticsFor(coverage, production).filter(
      (issue) => issue.code === 'coverage-policy-uncovered',
    )
    expect(found).toEqual([
      {
        code: 'coverage-policy-uncovered',
        path: 'vitest.ci.config.ts',
        message:
          'policy background pattern src/contexts/extension-runtime/** has files but no threshold entry',
      },
    ])
  })

  it('passes the background partial migration once extension-runtime inherits the floor', () => {
    const production = [
      ...baseProduction,
      'src/contexts/extension-runtime/application/a.ts',
    ]
    const shape: CoverageShape = {
      ...coverage,
      thresholds: {
        ...thresholds,
        'src/contexts/extension-runtime/**': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
      },
    }
    expect(diagnosticsFor(shape, production)).toEqual([])
  })

  it.each([
    ['settings', 'storage'],
    ['analytics', 'storage'],
    ['backup', 'import-export'],
  ])('requires the inherited policy in %s', (context, id) => {
    const pattern = `src/contexts/${context}/**`
    const production = [
      ...baseProduction,
      `src/contexts/${context}/application/a.ts`,
    ]
    const missing = diagnosticsFor(coverage, production)
    expect(missing).toEqual([
      {
        code: 'coverage-policy-uncovered',
        path: 'vitest.ci.config.ts',
        message: `policy ${id} pattern ${pattern} has files but no threshold entry`,
      },
    ])
    const floor = { statements: 95, branches: 90, functions: 95, lines: 95 }
    expect(
      diagnosticsFor(
        { ...coverage, thresholds: { ...thresholds, [pattern]: floor } },
        production,
      ),
    ).toEqual([])
  })

  it('requires the background branch floor in the overlapping AI Chat glob', () => {
    const pattern = 'src/contexts/ai-chat/**'
    const production = [
      ...baseProduction,
      'src/contexts/ai-chat/application/a.ts',
    ]
    const shape = {
      ...coverage,
      thresholds: {
        ...thresholds,
        [pattern]: { statements: 95, branches: 85, functions: 95, lines: 95 },
      },
    }
    expect(diagnosticsFor(shape, production)).toEqual([
      {
        code: 'coverage-floor',
        path: 'vitest.ci.config.ts',
        message: `${pattern} branches must be at least 90`,
      },
    ])
  })

  it('rejects unknown layers even in registered Contexts', () => {
    const file = 'src/contexts/saved-tabs/unknown/a.ts'
    expect(diagnosticsFor(coverage, [...baseProduction, file])).toEqual([
      {
        code: 'coverage-policy-unclassified',
        path: file,
        message: 'production file has no owner/policy classification',
      },
    ])
  })

  it('fails when a migrated glob is registered one point below the policy floor', () => {
    const production = [
      ...baseProduction,
      'src/contexts/ai-chat/application/conversation-history.ts',
    ]
    const shape: CoverageShape = {
      ...coverage,
      thresholds: {
        ...thresholds,
        'src/contexts/ai-chat/**': {
          statements: 94,
          branches: 90,
          functions: 95,
          lines: 95,
        },
      },
    }
    expect(codesFor(shape, production)).toContain('coverage-floor')
  })

  it('fails for an unknown Context and for an unclassified production file', () => {
    expect(
      codesFor(coverage, [
        ...baseProduction,
        'src/contexts/unknown-x/domain/a.ts',
      ]),
    ).toContain('coverage-policy-unknown-context')
    expect(
      codesFor(coverage, [...baseProduction, 'src/new-area/a.ts']),
    ).toContain('coverage-policy-unclassified')
  })

  it('fails when an exclusion hides a policy target without an audit entry', () => {
    const shape: CoverageShape = {
      ...coverage,
      exclude: [...exclude, 'src/lib/storage/**'],
    }
    expect(codesFor(shape, baseProduction)).toEqual(
      expect.arrayContaining([
        'coverage-exclusion',
        'coverage-exclusion-unaudited',
      ]),
    )
  })

  it('classifies owners by policy ID instead of by path alone', () => {
    expect(
      classifyProductionFile('src/contexts/ai-chat/application/a.ts'),
    ).toEqual({ owner: 'context:ai-chat', policyId: 'ai-chat' })
    expect(classifyProductionFile('src/features/ai-chat/lib/a.ts')).toEqual({
      owner: 'feature:ai-chat',
      policyId: 'ai-chat',
    })
    expect(
      classifyProductionFile(
        'src/contexts/saved-tabs/infrastructure/persistence/a.ts',
      ),
    ).toEqual({
      owner: 'context:saved-tabs/infrastructure/persistence',
      policyId: 'saved-tabs-persistence',
    })
    expect(classifyProductionFile('src/app/composition/a.ts')).toEqual({
      owner: 'app:composition',
      policyId: 'global',
    })
    expect(
      classifyProductionFile('src/contexts/extension-runtime/application/a.ts'),
    ).toEqual({ owner: 'context:extension-runtime', policyId: 'background' })
    expect(classifyProductionFile('src/contexts/academy/domain/a.ts')).toEqual({
      owner: 'context:academy',
      policyId: 'global',
    })
    expect(
      classifyProductionFile('src/contexts/unknown-x/domain/a.ts'),
    ).toBeUndefined()
    expect(classifyProductionFile('src/new-area/a.ts')).toBeUndefined()
  })
})
