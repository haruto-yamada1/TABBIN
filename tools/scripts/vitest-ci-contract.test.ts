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

import { lineagePath, parseLineage } from './ci-contract/coverage-lineage.ts'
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

const fixtureConfigs = [
  ...gateFiles,
  configPath,
  'vitest.mutation.config.ts',
  lineagePath,
]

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

// 実 CLI で広い移行先 glob と exact successor の両方を検証する。
const probeStorageMigration = (root: string) => {
  const origin = 'src/lib/storage/settings.ts'
  const target = 'src/contexts/settings/application/settings.ts'
  const source = path.join(root, origin)
  const destination = path.join(root, target)
  const ledgerFile = path.join(root, lineagePath)
  const configFile = path.join(root, configPath)
  const sourceBytes = readFileSync(source)
  const ledgerText = readFileSync(ledgerFile, 'utf8')
  const configText = readFileSync(configFile, 'utf8')
  const value: unknown = JSON.parse(ledgerText)
  const lineage = parseLineage(value)
  const storageGlob = "'src/lib/storage/**': {"
  const floor = '{ statements: 95, branches: 88, functions: 90, lines: 95 },'
  const broad = configText.replace(
    storageGlob,
    `'src/contexts/settings/**': ${floor}\n        ${storageGlob}`,
  )
  if (broad === configText) {
    throw new Error('Storage glob fixture anchor missing')
  }
  try {
    mkdirSync(path.dirname(destination), { recursive: true })
    rmSync(source)
    writeFileSync(destination, sourceBytes)
    writeFileSync(
      ledgerFile,
      JSON.stringify({
        version: 1,
        ...lineage,
        successors: { ...lineage.successors, [origin]: [target] },
      }),
    )
    writeFileSync(configFile, broad)
    const missing = runContract(root)
    writeFileSync(
      configFile,
      broad.replace(
        storageGlob,
        `'${target}': ${floor}\n        ${storageGlob}`,
      ),
    )
    return { missing, accepted: runContract(root) }
  } finally {
    rmSync(destination, { force: true })
    writeFileSync(source, sourceBytes)
    writeFileSync(ledgerFile, ledgerText)
    writeFileSync(configFile, configText)
  }
}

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
    'rejects a protected file moving to a weaker layer without lineage',
    () => {
      const origin = 'src/contexts/saved-tabs/domain/entities/UrlRecord.ts'
      const target = 'src/contexts/saved-tabs/application/UrlRecord.ts'
      const source = path.join(fixtureRoot, origin)
      const destination = path.join(fixtureRoot, target)
      const original = readFileSync(source)
      try {
        rmSync(source)
        writeFileSync(destination, original)
        expect(runContract(fixtureRoot)).toEqual(
          failure(
            `[coverage-lineage-missing] ${lineagePath}: Missing successor for ${origin}`,
          ),
        )
      } finally {
        rmSync(destination, { force: true })
        writeFileSync(source, original)
      }
    },
    timeout,
  )

  it(
    'requires the exact successor threshold even with a valid Context glob',
    () => {
      const { missing, accepted } = probeStorageMigration(fixtureRoot)
      expect(missing).toEqual(
        failure(
          'policy storage pattern src/contexts/settings/application/settings.ts has files but no threshold entry',
        ),
      )
      expect(accepted.error).toBeUndefined()
      expect(accepted.status).toBe(0)
      expect(accepted.output).toContain('CI contract verified')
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
