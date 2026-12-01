import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { gateFiles } from './ci-contract/fixed-gates.ts'
import { collectInventory } from './ci-contract/repository.ts'

const projectRoot = path.resolve(import.meta.dirname, '..', '..')
const cli = path.join(import.meta.dirname, 'verify-vitest-ci-contract.ts')
const configPath = 'vitest.ci.config.ts'
const timeout = 30_000

const runContract = (root: string) => {
  const result = spawnSync(process.execPath, [cli, '--root', root], {
    encoding: 'utf8',
    timeout,
  })
  return {
    status: result.status,
    output: `${result.stdout}\n${result.stderr}`,
    error: result.error,
  }
}

const fixtureConfigs = [...gateFiles, configPath, 'vitest.mutation.config.ts']

/** 実設定を使い、ファイル名だけを一時treeへ複製する。 */
const populateFixture = (root: string): void => {
  for (const relative of collectInventory(projectRoot)) {
    const target = path.join(root, relative)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, '')
  }
  for (const relative of fixtureConfigs) {
    const target = path.join(root, relative)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, readFileSync(path.join(projectRoot, relative)))
  }
  symlinkSync(
    path.join(projectRoot, 'node_modules'),
    path.join(root, 'node_modules'),
    'junction',
  )
}

const editFile = (
  root: string,
  file: string,
  edit: (content: string) => string,
  verify: () => void,
): void => {
  const target = path.join(root, file)
  const original = readFileSync(target, 'utf8')
  const changed = edit(original)
  if (changed === original) {
    throw new Error(`Fixture mutation did not change ${file}`)
  }
  try {
    writeFileSync(target, changed)
    verify()
  } finally {
    writeFileSync(target, original)
  }
}

const failure = (diagnostic: string) => ({
  status: 1,
  output: expect.stringContaining(diagnostic),
  error: undefined,
})

const excludeNodeTest = (content: string, file: string): string =>
  content.replace(
    'exclude: [\n            ...sharedExclude,',
    `exclude: [\n            ...sharedExclude,\n            '${file}',`,
  )

describe('independent CI contract CLI (#1211)', () => {
  let fixtureRoot = ''

  beforeAll(() => {
    fixtureRoot = mkdtempSync(path.join(os.tmpdir(), 'tabbin-ci-contract-'))
    populateFixture(fixtureRoot)
  }, timeout)

  afterAll(() => {
    if (fixtureRoot !== '') {
      rmSync(fixtureRoot, { recursive: true, force: true })
    }
  })

  it(
    'passes against the real tree without running Vitest',
    () => {
      const result = runContract(projectRoot)
      expect(result.error).toBeUndefined()
      expect(result.status).toBe(0)
      expect(result.output).toContain('CI contract verified')
    },
    timeout,
  )

  it(
    'passes the isolated positive fixture',
    () => {
      const result = runContract(fixtureRoot)
      expect(result.error).toBeUndefined()
      expect(result.status).toBe(0)
    },
    timeout,
  )

  it(
    'fails when this contract test itself is excluded',
    () => {
      const file = 'tools/scripts/vitest-ci-contract.test.ts'
      editFile(
        fixtureRoot,
        configPath,
        (content) => excludeNodeTest(content, file),
        () => {
          expect(runContract(fixtureRoot)).toEqual(
            failure(`[test-undetected] ${file}`),
          )
        },
      )
    },
    timeout,
  )

  it(
    'fails when another node test is excluded',
    () => {
      const file = 'wxt.config.test.ts'
      editFile(
        fixtureRoot,
        configPath,
        (content) => excludeNodeTest(content, file),
        () => {
          expect(runContract(fixtureRoot)).toEqual(
            failure(`[test-undetected] ${file}`),
          )
        },
      )
    },
    timeout,
  )

  it(
    'fails when a test is detected by two projects',
    () => {
      editFile(
        fixtureRoot,
        configPath,
        (content) =>
          content.replace(
            "'src/**/*.test.tsx',",
            "'src/**/*.test.tsx',\n            'wxt.config.test.ts',",
          ),
        () => {
          expect(runContract(fixtureRoot)).toEqual(
            failure('[test-duplicated] wxt.config.test.ts'),
          )
        },
      )
    },
    timeout,
  )

  it(
    'fails on a new root test that is not detected',
    () => {
      const file = path.join(fixtureRoot, 'probe-root.test.ts')
      try {
        writeFileSync(file, '')
        expect(runContract(fixtureRoot)).toEqual(
          failure('[test-undetected] probe-root.test.ts'),
        )
      } finally {
        rmSync(file, { force: true })
      }
    },
    timeout,
  )

  it(
    'fails when a threshold disappears',
    () => {
      editFile(
        fixtureRoot,
        configPath,
        (content) => content.replace('statements: 90,', ''),
        () => {
          expect(runContract(fixtureRoot)).toEqual(failure('[coverage-floor]'))
        },
      )
    },
    timeout,
  )

  it(
    'fails when an exclusion has no recorded reason',
    () => {
      editFile(
        fixtureRoot,
        configPath,
        (content) =>
          content.replace(
            "'src/lib/storybook/**',",
            "'src/lib/storybook/**',\n        'src/contexts/**',",
          ),
        () => {
          expect(runContract(fixtureRoot)).toEqual(
            failure('[coverage-exclusion]'),
          )
        },
      )
    },
    timeout,
  )

  it(
    'fails when a workflow job disappears',
    () => {
      editFile(
        fixtureRoot,
        '.github/workflows/ci.yml',
        (content) => content.replace('  coverage:\n', '  removed-coverage:\n'),
        () => {
          expect(runContract(fixtureRoot)).toEqual(failure('[gate-job]'))
        },
      )
    },
    timeout,
  )

  it(
    'fails when the independent step disappears',
    () => {
      editFile(
        fixtureRoot,
        '.github/workflows/ci.yml',
        (content) =>
          content.replace(
            'run: bun run verify:vitest-ci-contract',
            'run: echo skipped',
          ),
        () => {
          expect(runContract(fixtureRoot)).toEqual(
            failure('[gate-independent-step]'),
          )
        },
      )
    },
    timeout,
  )

  it(
    'fails closed on a malformed config',
    () => {
      editFile(
        fixtureRoot,
        configPath,
        () => 'export default null',
        () => {
          expect(runContract(fixtureRoot)).toEqual(
            failure('[repository-error]'),
          )
        },
      )
    },
    timeout,
  )

  it(
    'fails on an unknown project',
    () => {
      editFile(
        fixtureRoot,
        configPath,
        (content) => content.replace("name: 'node'", "name: 'unknown'"),
        () => {
          expect(runContract(fixtureRoot)).toEqual(failure('[test-projects]'))
        },
      )
    },
    timeout,
  )

  it(
    'fails closed when a required file cannot be read',
    () => {
      const file = path.join(fixtureRoot, configPath)
      const original = readFileSync(file)
      try {
        rmSync(file)
        expect(runContract(fixtureRoot)).toEqual(failure('[repository-error]'))
      } finally {
        writeFileSync(file, original)
      }
    },
    timeout,
  )
})
