import { describe, expect, it } from 'vitest'

import { validateTestEnvironment } from './test-environment.ts'
import { parseDiscovery, verifyDiscoveryOutput } from './vitest-discovery.ts'

const apiResult = (file: string) => ({
  projects: [{ name: 'node', environment: 'node', literalIncludes: [] }],
  files: [{ file, projectName: 'node', pool: 'threads' }],
})

const output = (file: string): string =>
  JSON.stringify({
    ci: apiResult(file),
    mutation: apiResult(file),
    coverage: { include: [], exclude: [], thresholds: {} },
  })

describe('Vitest discovery output', () => {
  it('normalizes Windows separators to repository-relative paths', () => {
    const result = parseDiscovery(
      String.raw`C:\repo`,
      output(String.raw`C:\repo\src\sample.test.ts`),
    )
    expect(result.ci.files).toEqual([
      { file: 'src/sample.test.ts', projectName: 'node', pool: 'threads' },
    ])
  })

  it.each([String.raw`\\SERVER\share\repo`, '//SERVER/share/repo'])(
    'normalizes Windows UNC paths from %s',
    (root) => {
      const result = parseDiscovery(
        root,
        output('//server/share/repo/src/sample.test.ts'),
      )
      expect(result.ci.files.map(({ file }) => file)).toEqual([
        'src/sample.test.ts',
      ])
      expect(() =>
        parseDiscovery(root, output('//SERVER/other/repo/src/sample.test.ts')),
      ).toThrow(/outside the repository/)
      expect(() =>
        parseDiscovery(
          root,
          output('//server/share/repo-other/src/sample.test.ts'),
        ),
      ).toThrow(/outside the repository/)
    },
  )

  it.each([
    ['not JSON', /JSON/],
    ['{"ci":{"projects":[],"files":[]}}', /empty or invalid CI/],
    ['{"ci":{"projects":[null],"files":[42]}}', /project must be an object/],
    [output('/tmp/elsewhere/sample.test.ts'), /outside the repository/],
    [output('src/sample.test.ts'), /non-absolute path/],
  ])('rejects unusable discovery data (%s)', (payload, message) => {
    expect(() => parseDiscovery('/repo', payload)).toThrow(message)
  })

  it('fails closed on a nonzero Vitest process even with valid JSON', () => {
    expect(() =>
      verifyDiscoveryOutput('/repo', {
        status: 1,
        stdout: output('/repo/src/sample.test.ts'),
        stderr: 'fixture failed',
      }),
    ).toThrow('Vitest discovery exited with 1: fixture failed')
  })
})

const directive = (env: string, runner = 'vitest'): string =>
  `// @${runner}-environment ${env}`
const metadata = (env: string): string => `// @tabbin-test-environment ${env}`

describe('test environment expectations', () => {
  it.each([
    ['presentation/view.test.ts', metadata('dom'), 'node', 'node'],
    [
      'presentation/view.test.ts',
      `${metadata('dom')}\n${directive('node')}`,
      'dom',
      'happy-dom',
    ],
    [
      'src/contexts/new/domain/logic.test.ts',
      directive('jsdom'),
      'node',
      'node',
    ],
    ['src/contexts/new/application/useCase.test.ts', '', 'dom', 'happy-dom'],
    [
      'src/contexts/new/presentation/view.test.tsx',
      directive('node'),
      'node',
      'node',
    ],
    [
      'src/contexts/new/presentation/view.test.ts',
      directive('edge-runtime'),
      'node',
      'node',
    ],
    [
      'src/contexts/new/presentation/view.test.ts',
      metadata('edge'),
      'node',
      'node',
    ],
  ])(
    'rejects the wrong runtime for %s',
    (file, source, project, defaultEnvironment) => {
      expect(
        validateTestEnvironment(file, source, project, defaultEnvironment),
      ).toEqual([
        expect.objectContaining({ code: 'test-environment', path: file }),
      ])
    },
  )

  it.each([
    [
      'presentation/view.test.ts',
      `${metadata('dom')}\n${directive('jsdom', 'jest')}`,
      'node',
      'node',
    ],
    [
      'presentation/controller.test.ts',
      '// browser.chrome mock only',
      'node',
      'node',
    ],
    ['presentation/render.node.test.tsx', directive('node'), 'node', 'node'],
    ['presentation/view.test.tsx', directive('jsdom'), 'dom', 'happy-dom'],
  ])(
    'accepts the declared runtime for %s',
    (file, source, project, defaultEnvironment) => {
      expect(
        validateTestEnvironment(file, source, project, defaultEnvironment),
      ).toEqual([])
    },
  )
})
