import { describe, expect, it } from 'vitest'

import { classifyTestFiles, matchesGlob } from './discovery.ts'
import type { ProjectShape } from './types.ts'

describe('glob matcher used by this contract', () => {
  it('matches the pattern shapes used in vitest.ci.config.ts', () => {
    expect(matchesGlob('src/lib/a/b.test.ts', 'src/lib/**/*.test.ts')).toBe(
      true,
    )
    expect(matchesGlob('src/lib/a.test.ts', 'src/lib/**/*.test.ts')).toBe(true)
    expect(matchesGlob('src/lib/a.test.tsx', 'src/lib/**/*.test.ts')).toBe(
      false,
    )
    expect(
      matchesGlob(
        'src/.cache/x.test.ts',
        '**/.{idea,git,cache,output,temp}/**',
      ),
    ).toBe(true)
    expect(matchesGlob('wxt.config.test.ts', 'wxt.config.test.ts')).toBe(true)
    expect(
      matchesGlob(
        'src/features/x/lib/y.test.ts',
        'src/features/**/lib/**/*.test.ts',
      ),
    ).toBe(true)
  })
})

describe('migration fixtures for the detection contract', () => {
  const fixtureProjects: ProjectShape[] = [
    {
      name: 'dom',
      environment: 'happy-dom',
      include: ['src/**/*.test.tsx'],
      exclude: [],
    },
    {
      name: 'node',
      environment: 'node',
      include: ['src/contexts/**/*.test.ts', 'src/lib/**/*.test.ts'],
      exclude: [],
    },
  ]

  it('detects a fictional new Context domain test via the contexts glob', () => {
    const result = classifyTestFiles(
      ['src/contexts/academy/domain/quiz.test.ts'],
      fixtureProjects,
    )
    expect(result.undetected).toEqual([])
    expect(
      result.detectedBy.get('src/contexts/academy/domain/quiz.test.ts'),
    ).toEqual(['node'])
  })

  it('flags a test in a directory no project includes as undetected', () => {
    const result = classifyTestFiles(
      ['src/hooks/useThing.test.ts'],
      fixtureProjects,
    )
    expect(result.undetected).toEqual(['src/hooks/useThing.test.ts'])
  })

  it('flags a file matched by two projects as duplicated', () => {
    const overlapping: ProjectShape[] = [
      ...fixtureProjects,
      {
        name: 'extra',
        environment: 'node',
        include: ['src/lib/**/*.test.ts'],
        exclude: [],
      },
    ]
    const result = classifyTestFiles(['src/lib/a.test.ts'], overlapping)
    expect(result.duplicated).toEqual(['src/lib/a.test.ts'])
  })

  it('flags a tsx test assigned to a node-environment project', () => {
    const wrong: ProjectShape[] = [
      {
        name: 'node',
        environment: 'node',
        include: ['src/**/*.test.tsx'],
        exclude: [],
      },
    ]
    const result = classifyTestFiles(['src/components/W.test.tsx'], wrong)
    expect(result.wrongEnvironment).toEqual(['src/components/W.test.tsx'])
  })
})
