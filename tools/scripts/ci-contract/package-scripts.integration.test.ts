import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
// oxlint-disable-next-line vitest/no-import-node-test -- Runs outside Vitest discovery.
import { it } from 'node:test'

import { requireRecord, requireString } from './types.ts'

const projectRoot = path.resolve(import.meta.dirname, '..', '..', '..')
const dependency = 'src/feature/answer.ts'
const affected = 'src/feature/answer.test.ts'
const unrelated = 'src/feature/unrelated.test.ts'
const dom = 'src/feature/controls.dom.test.ts'
const overridden = 'src/feature/environment.test.ts'

const sources = {
  [dependency]: 'export const answer = () => 42',
  [affected]: `import { expect, test } from 'vitest'
    import { answer } from './answer'
    test('node test imports the changed source', () => {
      expect([answer(), typeof window]).toEqual([42, 'undefined'])
    })
  `,
  [unrelated]: `import { expect, test } from 'vitest'
    test('unrelated node test', () => expect(typeof window).toBe('undefined'))
  `,
  [overridden]: `// @vitest-environment jsdom
    import { expect, test } from 'vitest'
    test('node project honors the file override', () => expect(typeof document).toBe('object'))
  `,
  [dom]: `import { expect, test } from 'vitest'
    import { answer } from './answer'
    test('DOM test uses the resolved environment and imports the changed source', () => {
      expect([answer(), document.createElement('div').tagName]).toEqual([42, 'DIV'])
    })
  `,
  'src/test/setup-console.ts': '',
  'src/test/setup-global-state.ts': '',
}

const run = (root: string, command: string, ...args: string[]): void => {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  )
  const result = spawnSync(command, args, {
    env,
    cwd: root,
    encoding: 'utf8',
    timeout: 30_000,
  })
  assert.ifError(result.error)
  assert.equal(
    result.status,
    0,
    `${command} ${args.join(' ')}\n${result.stdout}\n${result.stderr}`,
  )
}

const setup = (root: string): void => {
  for (const file of [
    'package.json',
    'vitest.ci.config.ts',
    'tools/scripts/ci-contract/discovery-directories.ts',
  ]) {
    mkdirSync(path.join(root, path.dirname(file)), { recursive: true })
    copyFileSync(path.join(projectRoot, file), path.join(root, file))
  }
  symlinkSync(
    path.join(projectRoot, 'node_modules'),
    path.join(root, 'node_modules'),
    'junction',
  )
  for (const [file, source] of Object.entries(sources)) {
    mkdirSync(path.join(root, path.dirname(file)), { recursive: true })
    writeFileSync(path.join(root, file), source)
  }
  writeFileSync(
    path.join(root, '.gitignore'),
    'node_modules\n.vitest-cache\ncoverage\nvitest-report.json\n',
  )
  run(root, 'git', 'init', '--quiet')
  run(
    root,
    'git',
    'add',
    '--',
    '.gitignore',
    'package.json',
    'vitest.ci.config.ts',
    'src',
    'tools',
  )
  run(
    root,
    'git',
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    '-c',
    'commit.gpgsign=false',
    '-c',
    `core.hooksPath=${path.join(root, '.git', 'fixture-hooks')}`,
    'commit',
    '--quiet',
    '-m',
    'fixture',
  )
  writeFileSync(
    path.join(root, dependency),
    `${sources[dependency]}\n// changed but still returns 42`,
  )
}

const runTestScript = (
  root: string,
  name: string,
  ...args: string[]
): string[] => {
  const report = path.join(root, 'vitest-report.json')
  rmSync(report, { force: true })
  run(
    root,
    'bun',
    'run',
    name,
    ...args,
    '--reporter=default',
    '--reporter=json',
    `--outputFile.json=${report}`,
    // Dependencies are linked to the checkout, but fixture transforms must be isolated.
    `--fsModuleCachePath=${path.join(root, '.vitest-cache')}`,
  )
  const result: unknown = JSON.parse(readFileSync(report, 'utf8'))
  const testResults = requireRecord(result, 'Vitest report').testResults
  assert.ok(Array.isArray(testResults))
  return testResults
    .map((suite: unknown) => {
      const file = requireString(
        requireRecord(suite, 'test file').name,
        'test file name',
      )
      return path.relative(root, file).replaceAll('\\', '/')
    })
    .toSorted()
}

const all = [affected, unrelated, dom, overridden].toSorted()
const cases = [
  { name: 'test', files: all },
  { name: 'test:coverage', files: all },
  { name: 'test:node', files: [affected, overridden, unrelated] },
  { name: 'test:dom', files: [dom] },
  { name: 'test:changed', files: [affected, dom] },
  { name: 'test:related', files: [affected, dom], args: [dependency] },
]

for (const { name, files, args = [] } of cases) {
  void it(`${name} runs the expected files in the declared environment`, () => {
    const root = mkdtempSync(
      path.join(realpathSync(os.tmpdir()), 'tabbin-test-scripts-'),
    )
    try {
      setup(root)
      assert.deepEqual(runTestScript(root, name, ...args), files)
      assert.equal(
        existsSync(path.join(root, 'coverage/coverage-final.json')),
        name === 'test:coverage',
      )
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
}
