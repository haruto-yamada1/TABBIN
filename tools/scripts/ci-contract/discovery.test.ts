import { describe, expect, it } from 'vitest'

import { matchesGlob } from './coverage-glob.ts'
import { validateDiscovery } from './discovery.ts'
import { testOwner } from './inventory.ts'
import type { Discovery } from './vitest-discovery.ts'

const domain = 'src/contexts/example/domain/model.test.ts'
const dom = 'src/contexts/example/presentation/view.dom.test.ts'
const nodeTsx = 'modules/format.node.test.tsx'
const override = 'src/contexts/example/presentation/controller.test.ts'
const files = [
  { file: domain, projectName: 'node', pool: 'threads' },
  { file: dom, projectName: 'dom', pool: 'threads' },
  { file: nodeTsx, projectName: 'node', pool: 'threads' },
  { file: override, projectName: 'node', pool: 'threads' },
]
const projects = [
  { name: 'node', environment: 'node', literalIncludes: [] },
  { name: 'dom', environment: 'happy-dom', literalIncludes: [] },
]
const mutation = {
  projects: projects.filter(({ name }) => name === 'node'),
  files: files.filter(({ file }) => file === domain),
}
const environmentDirective = (env: string, runner = 'vitest'): string =>
  `// @${runner}-environment ${env}`
const validate = (
  discovery: Discovery,
  inventory = files.map((spec) => spec.file),
) =>
  validateDiscovery(inventory, discovery, mutation, (file) =>
    file === override ? environmentDirective('jsdom') : '',
  )

describe('Vitest discovery policy', () => {
  it('accepts a Context node/domain test, DOM .ts, explicit Node .tsx and a legitimate override', () => {
    expect(validate({ projects, files })).toEqual([])
  })

  it('diagnoses file-by-file drift even if the total stays the same', () => {
    expect(
      validate({ projects, files }, [dom, nodeTsx, override, 'root.test.ts']),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'test-undetected',
          path: 'root.test.ts',
        }),
        expect.objectContaining({ code: 'test-unexpected', path: domain }),
        expect.objectContaining({
          code: 'test-mutation-missing',
          path: domain,
        }),
      ]),
    )
  })

  it('requires a runnable specification from exactly one project', () => {
    expect(
      validate({
        projects,
        files: [
          ...files,
          { file: domain, projectName: 'dom', pool: 'typescript' },
        ],
      }),
    ).toEqual([
      expect.objectContaining({ code: 'test-duplicated', path: domain }),
      expect.objectContaining({ code: 'test-projects', path: domain }),
    ])
  })

  it('rejects known special tests captured by the CI unit config', () => {
    const file = 'tests/profile/saved-tabs-profiler.test.ts'
    expect(
      validate({
        projects,
        files: [...files, { file, projectName: 'node', pool: 'threads' }],
      }),
    ).toContainEqual(
      expect.objectContaining({ code: 'test-unexpected', path: file }),
    )
  })

  it('accepts only explicitly owned runner or supported unit types', () => {
    expect(
      [
        'tools/ci-audit/install.test.mjs',
        'tests/profile/saved-tabs-profiler.test.ts',
        'e2e/example.extension.spec.ts',
        'e2e/new.spec.ts',
        'tests-examples/demo-todo-app.spec.ts',
        'src/view.stories.tsx',
        'src/view.stories.jsx',
        'modules/view.stories.test.tsx',
        'modules/new.test.mjs',
        'modules/new.spec.ts',
        'modules/new.test-d.ts',
        'modules/__tests__/example.ts',
        'evals/codex-issues/cases/synthetic/hidden-ui.test.txt',
      ].map(testOwner),
    ).toEqual([
      'node:test (ci:test)',
      'profiling (harness:profile)',
      'Playwright',
      'unknown',
      'Playwright example (manual)',
      'Storybook',
      'Storybook',
      'Vitest',
      'unknown',
      'unknown',
      'unknown',
      'unknown',
      'Codex issue evaluation fixture',
    ])
  })

  it('preserves native coverage glob matching for nested and direct files', () => {
    expect(matchesGlob('src/lib/a/b.ts', 'src/lib/**/*.ts')).toBe(true)
    expect(matchesGlob('src/lib/a.ts', 'src/lib/**/*.ts')).toBe(true)
    expect(matchesGlob('src/lib/a.tsx', 'src/lib/**/*.ts')).toBe(false)
    expect(
      matchesGlob('src/.cache/x.ts', '**/.{idea,git,cache,output,temp}/**'),
    ).toBe(true)
  })
})
