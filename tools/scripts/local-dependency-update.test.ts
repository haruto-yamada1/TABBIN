import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import {
  analyzeManifest,
  classifyManifest,
  isAllowedNormalUpdate,
  legacyManifestPath,
  localManifestPath,
  parseNormalRange,
  validateManifestPolicy,
} from './local-dependency-policy'
import {
  applyUpdatePlan,
  buildNcuArguments,
  buildNcuFilter,
  buildUpdatePlan,
  classifyInstallDiagnostic,
  installDependencies,
  parseCliArguments,
  sanitizeLogText,
  verifyManifestUpdates,
} from './local-dependency-update'
import type {
  CandidateQueryRequest,
  InstallOutcome,
  UpdatePlan,
} from './local-dependency-update'

type StringMap = Record<string, string>

type RootManifest = {
  readonly name: string
  readonly private: boolean
  readonly scripts: Record<string, string>
  readonly packageManager: string
  readonly engines: Record<string, string>
  readonly dependencies: StringMap
  readonly devDependencies: StringMap
  readonly overrides: Record<string, unknown>
  readonly optionalDependencies?: StringMap
  readonly patchedDependencies?: StringMap
  readonly [key: string]: unknown
}

type ManifestInput = {
  readonly deps?: StringMap
  readonly dev?: StringMap
  readonly optional?: StringMap
  readonly overrides?: StringMap
  readonly patches?: StringMap
  readonly scripts?: StringMap
  readonly description?: string
}

type RepoTexts = {
  readonly rootText: string
  readonly legacyText: string
  readonly lockText: string
}

const roots: string[] = []
const baseScripts: StringMap = {
  'deps:check': 'bun tools/scripts/local-dependency-update.ts check',
  'deps:update': 'bun tools/scripts/local-dependency-update.ts update',
  'deps:verify': 'bun tools/scripts/local-dependency-update.ts verify',
  'deps:install': 'bun tools/scripts/local-dependency-update.ts install',
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

const createRoot = (): string => {
  const root = mkdtempSync(path.join(tmpdir(), 'tabbin-local-dependency-'))
  roots.push(root)
  return root
}

const writeText = (root: string, relativePath: string, content: string) => {
  const filePath = path.join(root, relativePath)
  mkdirSync(path.dirname(filePath), { recursive: true })
  writeFileSync(filePath, content)
}

const writeJson = (root: string, relativePath: string, value: unknown) => {
  writeText(root, relativePath, `${JSON.stringify(value, null, 2)}\n`)
}

const readText = (root: string, relativePath: string): string =>
  readFileSync(path.join(root, relativePath), 'utf8')

const writeToolchain = (root: string, bunVersion = '1.3.14') => {
  writeText(root, '.node-version', '24.22.1\n')
  writeText(root, '.bun-version', `${bunVersion}\n`)
  writeText(
    root,
    '.github/workflows/ci.yml',
    [
      'steps:',
      '  - uses: actions/setup-node@v4',
      '    with:',
      "      node-version-file: '.node-version'",
      '  - uses: oven-sh/setup-bun@v2',
      '    with:',
      "      bun-version-file: '.bun-version'",
      '',
    ].join('\n'),
  )
}

const makeRoot = (input: ManifestInput = {}): RootManifest => ({
  name: 'fixture',
  private: true,
  scripts: { ...baseScripts, ...input.scripts },
  packageManager: 'bun@1.3.14',
  engines: { node: '24.x', bun: '1.3.14' },
  dependencies: { ...input.deps },
  devDependencies: {
    '@types/node': '^24.19.2',
    'node-forge': '1.6.0',
    ...input.dev,
  },
  overrides: {
    'node-forge': '1.6.0',
    ...input.overrides,
  },
  ...(input.optional === undefined
    ? {}
    : { optionalDependencies: input.optional }),
  ...(input.patches === undefined
    ? {}
    : { patchedDependencies: input.patches }),
  ...(input.description === undefined
    ? {}
    : { description: input.description }),
})

const makeLegacy = (dependencies: StringMap): Record<string, unknown> => ({
  name: '@tabbin/legacy-tooling',
  private: true,
  type: 'module',
  dependencies,
})

const git = (root: string, ...args: string[]): string =>
  execFileSync(
    'git',
    [
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'user.name=TABBIN test',
      '-c',
      'user.email=test@example.invalid',
      ...args,
    ],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  )

const initGit = (root: string) => {
  git(root, 'init', '--quiet')
  git(root, 'add', '--all')
  git(root, 'commit', '--quiet', '--no-gpg-sign', '-m', 'initial')
}

const setupRepo = (
  root: string,
  rootManifest: RootManifest,
  legacyManifest = makeLegacy({ alpha: '^1.0.0' }),
): RepoTexts => {
  writeToolchain(root)
  writeJson(root, localManifestPath, rootManifest)
  writeJson(root, legacyManifestPath, legacyManifest)
  writeText(root, 'bun.lock', '{"lockfileVersion":1}\n')
  initGit(root)
  return {
    rootText: readText(root, localManifestPath),
    legacyText: readText(root, legacyManifestPath),
    lockText: readText(root, 'bun.lock'),
  }
}

const richRoot = (): RootManifest =>
  makeRoot({
    deps: {
      react: '^19.3.1',
      'react-dom': '^19.3.1',
      zod: '^4.6.7',
      '@axe-core/playwright': '^4.13.0',
      'web-ext': '^10.7.0',
      'react-joyride': '3.2.0',
      '@tabbin/legacy-tooling': 'workspace:*',
    },
    dev: {
      oxlint: '^1.94.0',
      'oxlint-tsgolint': '^7.0.2007',
      vitest: '^5.1.0',
      '@vitest/coverage-v8': '^5.1.0',
      '@playwright/test': '^1.64.1',
      playwright: '^1.64.1',
      '@storybook/react': '^10.6.7',
      'eslint-plugin-storybook': '^10.6.7',
      storybook: '^10.6.7',
      '@stryker-mutator/core': '10.0.0',
      '@stryker-mutator/vitest-runner': '10.0.0',
      postcss: '^8.5.33',
      typescript: '7.0.2',
    },
    overrides: { postcss: '8.5.33', domutils: '4.1.2' },
    patches: {
      '@stryker-mutator/vitest-runner@10.0.0': 'patches/runner.patch',
      'domutils@4.1.2': 'patches/domutils.patch',
    },
  })

const reasonFor = (plan: UpdatePlan, name: string): string | undefined =>
  plan.skipped.find((item) => item.name === name)?.reason

const failedOutcome = (outcome: InstallOutcome) => {
  if (outcome.status !== 'failed') {
    throw new Error(`expected failed install outcome, got ${outcome.status}`)
  }
  return outcome
}

const successResult = (stdout = 'Saved lockfile\n', stderr = '') => ({
  status: 0,
  stdout,
  stderr,
  error: undefined,
})

describe('local dependency CLI arguments', () => {
  it('accepts only the documented argument shapes', () => {
    expect(parseCliArguments(['check'])).toStrictEqual({
      command: 'check',
      manifestPath: localManifestPath,
    })
    expect(parseCliArguments(['update'])).toStrictEqual({
      command: 'update',
      manifestPath: localManifestPath,
    })
    expect(parseCliArguments(['verify'])).toStrictEqual({ command: 'verify' })
    expect(parseCliArguments(['install'])).toStrictEqual({
      command: 'install',
    })
    const legacy = [
      '--packageFile',
      legacyManifestPath,
      '--configFilePath',
      '.',
    ]
    expect(parseCliArguments(['check', ...legacy])).toStrictEqual({
      command: 'check',
      manifestPath: legacyManifestPath,
    })
    expect(parseCliArguments(['update', '--', ...legacy])).toStrictEqual({
      command: 'update',
      manifestPath: legacyManifestPath,
    })
  })

  it('rejects extra arguments, arbitrary paths and ncu flags', () => {
    for (const args of [
      [],
      ['check', '--'],
      ['check', '--packageFile', 'other/package.json'],
      ['check', '--upgrade'],
      ['update', '--peer'],
      ['verify', '--packageFile', localManifestPath],
      ['install', 'extra'],
      ['unknown'],
    ]) {
      expect(() => parseCliArguments(args)).toThrow(/accept|Usage/)
    }
  })
})

describe('local dependency candidate planning', () => {
  it('uses one read-only plan, filters ineligible names and validates ncu args', () => {
    const root = createRoot()
    setupRepo(root, richRoot())
    const requests: CandidateQueryRequest[] = []
    const candidates = {
      react: '^19.3.2',
      'react-dom': '^19.3.2',
      vitest: '^5.1.1',
      '@vitest/coverage-v8': '^5.1.1',
      '@types/node': '^24.19.3',
    }
    const query = (request: CandidateQueryRequest) => {
      requests.push(request)
      return candidates
    }
    const first = buildUpdatePlan({
      root,
      manifestPath: localManifestPath,
      queryCandidates: query,
    })
    const second = buildUpdatePlan({
      root,
      manifestPath: localManifestPath,
      queryCandidates: query,
    })
    expect(first.nextText).toBe(second.nextText)
    expect(first.updates).toStrictEqual(second.updates)
    expect(first.changed).toBe(true)
    expect(first.updates.map(({ name }) => name).toSorted()).toStrictEqual([
      '@types/node',
      '@vitest/coverage-v8',
      'react',
      'react-dom',
      'vitest',
    ])
    expect(first.nextText).toContain('"react": "^19.3.2"')

    expect(first.skipped).toHaveLength(11)

    const request = requests[0]
    expect(request?.eligibleNames).toStrictEqual([
      '@playwright/test',
      '@storybook/react',
      '@types/node',
      '@vitest/coverage-v8',
      'eslint-plugin-storybook',
      'playwright',
      'react',
      'react-dom',
      'storybook',
      'vitest',
      'zod',
    ])
    expect(request?.args).toStrictEqual(
      buildNcuArguments(
        localManifestPath,
        buildNcuFilter(request?.eligibleNames ?? []),
      ),
    )
    expect(request?.args).toContain('--jsonUpgraded')
    expect(request?.args).toContain('--target')
    expect(request?.args).toContain('semver')
    expect(request?.args).toContain('--pre')
    expect(request?.args).toContain('0')
    expect(request?.args).toContain('--configFileName')
    expect(request?.args).toContain('.ncurc.json')
    expect(request?.args).toContain('--configFilePath')
    expect(request?.args).toContain('.')
    expect(request?.args).toContain('--packageFile')
    expect(request?.args).toContain(localManifestPath)
    expect(request?.args).not.toContain('--upgrade')
    expect(request?.args).not.toContain('--peer')

    expect(reasonFor(first, '@axe-core/playwright')).toContain('held-license')
    expect(reasonFor(first, 'web-ext')).toContain('MPL-2.0')
    expect(reasonFor(first, 'oxlint')).toContain('manual-review')
    expect(reasonFor(first, 'oxlint-tsgolint')).toContain(
      'peer dependency range',
    )
    expect(reasonFor(first, 'postcss')).toContain('override')
    expect(reasonFor(first, 'node-forge')).toContain('override')
    expect(reasonFor(first, '@stryker-mutator/vitest-runner')).toContain(
      'patched-dependency',
    )
    expect(reasonFor(first, '@stryker-mutator/core')).toContain('exact-pin')
    expect(reasonFor(first, 'react-joyride')).toContain('exact-pin')
    expect(reasonFor(first, 'typescript')).toContain('exact-pin')
    expect(reasonFor(first, '@tabbin/legacy-tooling')).toContain(
      'unsupported-range',
    )
  })

  it('reports exact-pin legacy dependencies without querying ncu', () => {
    const root = createRoot()
    setupRepo(root, makeRoot(), makeLegacy({ alpha: '1.2.3', beta: '2.0.0' }))
    let called = false
    const plan = buildUpdatePlan({
      root,
      manifestPath: legacyManifestPath,
      queryCandidates: () => {
        called = true
        return {}
      },
    })
    expect(called).toBe(false)
    expect(plan.changed).toBe(false)
    expect(plan.updates).toStrictEqual([])
    expect(plan.skipped.map(({ name }) => name)).toStrictEqual([
      'alpha',
      'beta',
    ])
    expect(
      plan.skipped.every(({ reason }) => reason.includes('exact-pin')),
    ).toBe(true)
    expect(plan.nextText).toBe(readText(root, legacyManifestPath))
  })

  it('validates candidate JSON shape and stable same-major semver rules', () => {
    expect(isAllowedNormalUpdate('^1.2.3', '^1.9.0')).toBe(true)
    expect(isAllowedNormalUpdate('~1.2.3', '~1.2.9')).toBe(true)
    expect(isAllowedNormalUpdate('^0.2.3', '^0.2.9')).toBe(true)
    expect(isAllowedNormalUpdate('^0.2.3', '^0.3.0')).toBe(false)
    expect(isAllowedNormalUpdate('^1.2.3', '~1.3.0')).toBe(false)
    expect(isAllowedNormalUpdate('^1.2.3', '^2.0.0')).toBe(false)
    expect(isAllowedNormalUpdate('^1.2.3', '^1.2.3')).toBe(false)
    expect(isAllowedNormalUpdate('^1.2.3', '^1.3.0-beta.1')).toBe(false)
    expect(isAllowedNormalUpdate('^1.2.3', '1.3.0')).toBe(false)
    expect(parseNormalRange('^1.2.3')).toStrictEqual({
      operator: '^',
      version: '1.2.3',
      major: 1,
    })
    expect(parseNormalRange('1.2.3')).toBeUndefined()

    const root = createRoot()
    setupRepo(root, makeRoot({ deps: { zod: '^4.6.7' } }))
    const runQuery = (candidate: unknown) =>
      buildUpdatePlan({
        root,
        manifestPath: localManifestPath,
        queryCandidates: () => candidate,
      })
    expect(() => runQuery([])).toThrow(/JSON object/)
    expect(() => runQuery({ unknown: '^1.0.0' })).toThrow(
      /unknown or ineligible/,
    )
    expect(() => runQuery({ zod: 12 })).toThrow(/must be a string/)
    expect(() => runQuery({ zod: '^5.0.0' })).toThrow(/Rejected candidate/)
    expect(() => runQuery({ zod: '~4.7.0' })).toThrow(/Rejected candidate/)
    expect(() => runQuery({ zod: '^4.7.0-beta.1' })).toThrow(
      /Rejected candidate/,
    )
    const valid = runQuery({ zod: '^4.7.0' })
    expect(valid.updates).toStrictEqual([
      {
        scope: 'dependencies',
        name: 'zod',
        from: '^4.6.7',
        to: '^4.7.0',
      },
    ])
  })

  it('escapes package names in ncu regex filters', () => {
    expect(buildNcuFilter(['zod', '@scope/pkg', 'a.b'])).toBe(
      String.raw`/^(?:@scope/pkg|a\.b|zod)$/`,
    )
    expect(() => buildNcuFilter([])).toThrow(/At least one eligible/)
  })
})

describe('local dependency policy and groups', () => {
  it('holds group candidates on partial or mismatched versions', () => {
    const partialRoot = createRoot()
    setupRepo(
      partialRoot,
      makeRoot({ deps: { react: '^19.3.1', 'react-dom': '^19.3.1' } }),
    )
    const partial = buildUpdatePlan({
      root: partialRoot,
      manifestPath: localManifestPath,
      queryCandidates: () => ({
        react: '^19.3.2',
        '@types/node': '^24.19.3',
      }),
    })
    expect(partial.updates).toStrictEqual([
      {
        scope: 'devDependencies',
        name: '@types/node',
        from: '^24.19.2',
        to: '^24.19.3',
      },
    ])
    expect(reasonFor(partial, 'react')).toContain('group-partial-candidate')
    expect(reasonFor(partial, 'react-dom')).toContain('group-partial-candidate')
    expect(reasonFor(partial, 'react-dom')).toContain('react-dom')

    const mismatchRoot = createRoot()
    setupRepo(
      mismatchRoot,
      makeRoot({ deps: { react: '^19.3.1', 'react-dom': '^19.3.1' } }),
    )
    const mismatch = buildUpdatePlan({
      root: mismatchRoot,
      manifestPath: localManifestPath,
      queryCandidates: () => ({
        react: '^19.3.2',
        'react-dom': '^19.3.3',
      }),
    })
    expect(mismatch.updates).toStrictEqual([])
    expect(reasonFor(mismatch, 'react')).toContain('group-candidate-mismatch')
    expect(reasonFor(mismatch, 'react-dom')).toContain(
      'group-candidate-mismatch',
    )
  })

  it('holds groups with baseline mismatch or ineligible members', () => {
    const root = createRoot()
    setupRepo(
      root,
      makeRoot({
        deps: { react: '^19.3.1', 'react-dom': '^19.3.0' },
        dev: {
          '@types/node': '24.19.2',
          storybook: '10.6.7',
          '@storybook/react': '^10.6.7',
        },
      }),
    )
    let called = false
    const plan = buildUpdatePlan({
      root,
      manifestPath: localManifestPath,
      queryCandidates: () => {
        called = true
        return {}
      },
    })
    expect(called).toBe(false)
    expect(reasonFor(plan, 'react')).toContain('group-baseline-mismatch')
    expect(reasonFor(plan, 'react-dom')).toContain('group-baseline-mismatch')
    expect(reasonFor(plan, '@storybook/react')).toContain('group-held')
    expect(reasonFor(plan, 'storybook')).toContain('exact-pin')
  })

  it('derives override, patch and Stryker constraints from the manifest', () => {
    const root = createRoot()
    writeToolchain(root)
    const validate = (manifest: unknown) =>
      validateManifestPolicy({
        root,
        manifestPath: localManifestPath,
        manifest,
      })
    expect(() =>
      validate(
        makeRoot({
          deps: { postcss: '^8.5.34' },
          overrides: { postcss: '8.5.33' },
        }),
      ),
    ).toThrow(/does not match its exact override/)
    expect(() =>
      validate(
        makeRoot({
          dev: { '@stryker-mutator/vitest-runner': '10.0.1' },
          patches: {
            '@stryker-mutator/vitest-runner@10.0.0': 'patches/runner.patch',
          },
        }),
      ),
    ).toThrow(/must match patch version/)
    expect(() =>
      validate(
        makeRoot({
          dev: {
            '@stryker-mutator/core': '10.0.1',
            '@stryker-mutator/vitest-runner': '10.0.0',
          },
          patches: {
            '@stryker-mutator/vitest-runner@10.0.0': 'patches/runner.patch',
          },
        }),
      ),
    ).toThrow(/same exact version/)
    expect(() =>
      validate(
        makeRoot({
          dev: { '@stryker-mutator/vitest-runner': '10.0.0' },
          overrides: { '@stryker-mutator/vitest-runner': '^10.0.0' },
          patches: {
            '@stryker-mutator/vitest-runner@10.0.0': 'patches/runner.patch',
          },
        }),
      ),
    ).toThrow(/Override for patched dependency/)
    expect(() =>
      validate(
        makeRoot({
          deps: { leftpad: '^1.2.3' },
          overrides: { leftpad: '1.2.3' },
        }),
      ),
    ).not.toThrow()
    const analyzed = analyzeManifest(
      makeRoot({
        deps: { leftpad: '^1.2.3' },
        overrides: { leftpad: '1.2.3' },
      }),
    )
    expect(
      classifyManifest(analyzed).find(({ line }) => line.name === 'leftpad')
        ?.reason,
    ).toContain('override')
    expect(() => analyzeManifest({ dependencies: { bad: 123 } })).toThrow(
      /must be a string/,
    )
  })

  it('reuses toolchain and node-forge release validation', () => {
    const root = createRoot()
    writeToolchain(root)
    const validate = (manifest: unknown) =>
      validateManifestPolicy({
        root,
        manifestPath: localManifestPath,
        manifest,
      })
    expect(() =>
      validate(makeRoot({ dev: { '@types/node': '^25.0.0' } })),
    ).toThrow(/Node major mismatch/)
    expect(() =>
      validate(
        makeRoot({
          dev: { 'node-forge': '1.5.0' },
          overrides: { 'node-forge': '1.5.0' },
        }),
      ),
    ).toThrow(/node-forge npm release binding is not approved/)
    writeToolchain(root, '1.3.15')
    expect(() => validate(makeRoot())).toThrow(/Bun version mismatch/)
  })
})

describe('local dependency HEAD validation', () => {
  it('rejects existing package.json scripts edits before querying', () => {
    const root = createRoot()
    const base = makeRoot({ deps: { zod: '^4.6.7' } })
    setupRepo(root, base)
    writeJson(
      root,
      localManifestPath,
      makeRoot({
        deps: { zod: '^4.6.7' },
        scripts: { 'deps:check': 'ncu' },
      }),
    )
    const edited = readText(root, localManifestPath)
    let called = false
    expect(() =>
      buildUpdatePlan({
        root,
        manifestPath: localManifestPath,
        queryCandidates: () => {
          called = true
          return { zod: '^4.7.0' }
        },
      }),
    ).toThrow(/Metadata or policy field changed: scripts/)
    expect(called).toBe(false)
    expect(readText(root, localManifestPath)).toBe(edited)
  })

  it('rejects invalid legacy edits before querying and concurrent edits after query', () => {
    const root = createRoot()
    setupRepo(root, makeRoot({ deps: { zod: '^4.6.7' } }))
    writeJson(
      root,
      legacyManifestPath,
      makeLegacy({ alpha: '^1.0.0', beta: '^1.0.0' }),
    )
    let called = false
    expect(() =>
      buildUpdatePlan({
        root,
        manifestPath: localManifestPath,
        queryCandidates: () => {
          called = true
          return { zod: '^4.7.0' }
        },
      }),
    ).toThrow(/Dependency addition is not allowed: dependencies\.beta/)
    expect(called).toBe(false)

    const concurrentRoot = createRoot()
    const original = setupRepo(
      concurrentRoot,
      makeRoot({ deps: { zod: '^4.6.7' } }),
    )
    expect(() =>
      buildUpdatePlan({
        root: concurrentRoot,
        manifestPath: localManifestPath,
        queryCandidates: () => {
          writeText(
            concurrentRoot,
            localManifestPath,
            original.rootText.replace('fixture', 'changed'),
          )
          return { zod: '^4.7.0' }
        },
      }),
    ).toThrow(/changed while preparing/)
  })
})

describe('local dependency verification', () => {
  it('verifies allowed updates across both manifests without writing', () => {
    const root = createRoot()
    const baseRoot = makeRoot({
      deps: {
        react: '^19.3.1',
        'react-dom': '^19.3.1',
        'web-ext': '^10.7.0',
      },
    })
    const texts = setupRepo(root, baseRoot)
    writeJson(
      root,
      localManifestPath,
      makeRoot({
        deps: {
          react: '^19.3.2',
          'react-dom': '^19.3.2',
          'web-ext': '^10.7.0',
        },
      }),
    )
    writeJson(root, legacyManifestPath, makeLegacy({ alpha: '^1.1.0' }))
    const beforeRoot = readText(root, localManifestPath)
    const beforeLegacy = readText(root, legacyManifestPath)
    const changes = verifyManifestUpdates({ root })
    expect(changes).toStrictEqual([
      {
        scope: 'dependencies',
        name: 'react',
        from: '^19.3.1',
        to: '^19.3.2',
      },
      {
        scope: 'dependencies',
        name: 'react-dom',
        from: '^19.3.1',
        to: '^19.3.2',
      },
      {
        scope: 'dependencies',
        name: 'alpha',
        from: '^1.0.0',
        to: '^1.1.0',
      },
    ])
    expect(readText(root, localManifestPath)).toBe(beforeRoot)
    expect(readText(root, legacyManifestPath)).toBe(beforeLegacy)
    expect(git(root, 'diff', '--cached', '--name-only')).toBe('')
    expect(texts.rootText).not.toBe(beforeRoot)
  })

  it('rejects additions, removals, metadata, held updates and invalid groups', () => {
    const root = createRoot()
    const baseRoot = makeRoot({
      deps: {
        react: '^19.3.1',
        'react-dom': '^19.3.1',
        'web-ext': '^10.7.0',
      },
    })
    const baseLegacy = makeLegacy({ alpha: '^1.0.0' })
    setupRepo(root, baseRoot, baseLegacy)
    const reject = (
      nextRoot: RootManifest,
      pattern: RegExp,
      nextLegacy: Record<string, unknown> = baseLegacy,
    ) => {
      writeJson(root, localManifestPath, nextRoot)
      writeJson(root, legacyManifestPath, nextLegacy)
      expect(() => verifyManifestUpdates({ root })).toThrow(pattern)
      writeJson(root, localManifestPath, baseRoot)
      writeJson(root, legacyManifestPath, baseLegacy)
    }
    reject(
      {
        ...baseRoot,
        dependencies: { ...baseRoot.dependencies, extra: '^1.0.0' },
      },
      /Dependency addition is not allowed: dependencies\.extra/,
    )
    reject(
      makeRoot({
        deps: { 'react-dom': '^19.3.1', 'web-ext': '^10.7.0' },
      }),
      /Dependency removal is not allowed: dependencies\.react/,
    )
    reject(
      {
        ...baseRoot,
        dependencies: { ...baseRoot.dependencies, 'web-ext': '^10.8.0' },
      },
      /Update of dependencies\.web-ext is not allowed.*held-license/,
    )
    reject(
      {
        ...baseRoot,
        dependencies: { ...baseRoot.dependencies, react: '^20.0.0' },
      },
      /same-major/,
    )
    reject(
      {
        ...baseRoot,
        dependencies: { ...baseRoot.dependencies, react: '^19.3.2' },
      },
      /Partial react group update rejected/,
    )
    reject(
      {
        ...baseRoot,
        dependencies: {
          ...baseRoot.dependencies,
          react: '^19.3.2',
          'react-dom': '^19.3.3',
        },
      },
      /react group must update to one shared version/,
    )
    reject(
      {
        ...baseRoot,
        scripts: { ...baseRoot.scripts, 'deps:check': 'ncu' },
      },
      /Metadata or policy field changed: scripts/,
    )
    reject(
      {
        ...baseRoot,
        overrides: { ...baseRoot.overrides, leftpad: '1.0.0' },
      },
      /Metadata or policy field changed: overrides/,
    )
    reject(
      {
        ...baseRoot,
        patchedDependencies: { 'leftpad@1.2.3': 'patches/leftpad.patch' },
      },
      /Metadata or policy field changed: patchedDependencies/,
    )
    reject(
      baseRoot,
      /Dependency addition is not allowed: dependencies\.beta/,
      makeLegacy({ alpha: '^1.0.0', beta: '^1.0.0' }),
    )
  })
})

describe('local dependency empty key transitions', () => {
  it('rejects empty dependency names on addition and removal', () => {
    const removalRoot = createRoot()
    setupRepo(removalRoot, makeRoot({ deps: { zod: '^4.6.7', '': '^1.0.0' } }))
    writeJson(
      removalRoot,
      localManifestPath,
      makeRoot({ deps: { zod: '^4.6.7' } }),
    )
    expect(() => verifyManifestUpdates({ root: removalRoot })).toThrow(
      'Dependency removal is not allowed: dependencies.',
    )

    const additionRoot = createRoot()
    setupRepo(additionRoot, makeRoot({ deps: { zod: '^4.6.7' } }))
    writeJson(
      additionRoot,
      localManifestPath,
      makeRoot({ deps: { zod: '^4.6.7', '': '^1.0.0' } }),
    )
    expect(() => verifyManifestUpdates({ root: additionRoot })).toThrow(
      'Dependency addition is not allowed: dependencies.',
    )
  })
})

describe('local dependency update application', () => {
  it('writes through a same-directory temporary file and leaves no temp file', () => {
    const root = createRoot()
    setupRepo(root, makeRoot({ deps: { zod: '^4.6.7' } }))
    const plan = buildUpdatePlan({
      root,
      manifestPath: localManifestPath,
      queryCandidates: () => ({ zod: '^4.7.0' }),
    })
    applyUpdatePlan(plan)
    expect(readText(root, localManifestPath)).toBe(plan.nextText)
    expect(
      readdirSync(root).filter((name) => name.endsWith('.tmp')),
    ).toStrictEqual([])
  })

  it('does not change the manifest when writing fails', () => {
    const root = createRoot()
    const original = setupRepo(
      root,
      makeRoot({ deps: { zod: '^4.6.7' } }),
    ).rootText
    const plan = buildUpdatePlan({
      root,
      manifestPath: localManifestPath,
      queryCandidates: () => ({ zod: '^4.7.0' }),
    })
    chmodSync(root, 0o555)
    try {
      expect(() => applyUpdatePlan(plan)).toThrow(
        /EACCES|EPERM|permission|denied/i,
      )
    } finally {
      chmodSync(root, 0o755)
    }
    expect(readText(root, localManifestPath)).toBe(original)
    expect(
      readdirSync(root).filter((name) => name.endsWith('.tmp')),
    ).toStrictEqual([])
  })

  it('refuses to overwrite a manifest changed after planning', () => {
    const root = createRoot()
    setupRepo(root, makeRoot({ deps: { zod: '^4.6.7' } }))
    const plan = buildUpdatePlan({
      root,
      manifestPath: localManifestPath,
      queryCandidates: () => ({ zod: '^4.7.0' }),
    })
    writeText(root, localManifestPath, 'external change\n')
    expect(() => applyUpdatePlan(plan)).toThrow(/changed while preparing/)
    expect(readText(root, localManifestPath)).toBe('external change\n')
  })
})

describe('local dependency installation', () => {
  it('skips install when neither manifest has changes', () => {
    const root = createRoot()
    setupRepo(root, makeRoot({ deps: { zod: '^4.6.7' } }))
    let called = false
    const outcome = installDependencies({
      root,
      runner: () => {
        called = true
        return successResult()
      },
    })
    expect(outcome).toStrictEqual({
      status: 'skipped',
      reason: 'no-manifest-changes',
    })
    expect(called).toBe(false)
  })

  it('runs the local installer and keeps stderr warnings on success', () => {
    const root = createRoot()
    const baseRoot = makeRoot({ deps: { zod: '^4.6.7' } })
    setupRepo(root, baseRoot)
    writeJson(root, localManifestPath, makeRoot({ deps: { zod: '^4.7.0' } }))
    const calls: string[] = []
    const outcome = installDependencies({
      root,
      runner: (cwd) => {
        calls.push(cwd)
        writeText(cwd, 'bun.lock', '{"lockfileVersion":1,"updated":true}\n')
        return successResult('Saved lockfile\n', 'warn: important notice\n')
      },
    })
    if (outcome.status !== 'installed') {
      throw new Error(`expected installed outcome, got ${outcome.status}`)
    }
    expect(outcome.warnings).toContain('important notice')
    expect(calls).toStrictEqual([root])
    expect(readText(root, 'bun.lock')).toContain('"updated":true')
  })

  it('restores HEAD files and redacts secrets on wait failure', () => {
    const root = createRoot()
    const texts = setupRepo(root, makeRoot({ deps: { zod: '^4.6.7' } }))
    writeJson(root, localManifestPath, makeRoot({ deps: { zod: '^4.7.0' } }))
    const outcome = failedOutcome(
      installDependencies({
        root,
        runner: () => {
          writeText(root, 'bun.lock', 'broken lock\n')
          return {
            status: 1,
            stdout: '',
            stderr:
              'error: zod@4.7.0 was published less than 7 days ago (minimumReleaseAge); token=npm_abcdefghijklmnopqrstuvwxyz123456\n',
            error: undefined,
          }
        },
      }),
    )
    expect(outcome).toMatchObject({
      status: 'failed',
      category: 'wait',
      restored: true,
    })
    expect(outcome.message).toContain('7日待機')
    expect(outcome.message).toContain('再実行')
    expect(outcome.message).toContain('設定')
    expect(outcome.message).not.toContain(
      'npm_abcdefghijklmnopqrstuvwxyz123456',
    )
    expect(outcome.stderr).not.toContain('npm_abcdefghijklmnopqrstuvwxyz123456')
    expect(readText(root, localManifestPath)).toBe(texts.rootText)
    expect(readText(root, legacyManifestPath)).toBe(texts.legacyText)
    expect(readText(root, 'bun.lock')).toBe(texts.lockText)
  })

  it('restores on general, peer and empty-output failures without false success', () => {
    const scenarios = [
      {
        status: 1,
        stderr: 'error: failed to resolve release channel: connection reset\n',
        stdout: '',
        category: 'general',
        phrase: '公開日時',
      },
      {
        status: 0,
        stderr: 'warn: Incorrect peer dependency "foo@1.0.0"\n',
        stdout: '',
        category: 'peer',
        phrase: 'peer dependency',
      },
      {
        status: 0,
        stderr: '',
        stdout: '',
        category: 'general',
        phrase: '出力が空',
      },
    ] as const
    for (const scenario of scenarios) {
      const root = createRoot()
      const texts = setupRepo(root, makeRoot({ deps: { zod: '^4.6.7' } }))
      writeJson(root, localManifestPath, makeRoot({ deps: { zod: '^4.7.0' } }))
      const outcome = failedOutcome(
        installDependencies({
          root,
          runner: () => {
            writeText(root, 'bun.lock', 'broken lock\n')
            return {
              status: scenario.status,
              stdout: scenario.stdout,
              stderr: scenario.stderr,
              error: undefined,
            }
          },
        }),
      )
      expect(outcome.category).toBe(scenario.category)
      expect(outcome.restored).toBe(true)
      expect(outcome.message).toContain(scenario.phrase)
      expect(readText(root, localManifestPath)).toBe(texts.rootText)
      expect(readText(root, 'bun.lock')).toBe(texts.lockText)
    }
  })

  it('requires an untouched index, matching lock and valid manifest diff', () => {
    const root = createRoot()
    setupRepo(root, makeRoot({ deps: { zod: '^4.6.7' } }))
    writeJson(root, localManifestPath, makeRoot({ deps: { zod: '^4.7.0' } }))
    git(root, 'add', '--', localManifestPath)
    let called = false
    expect(() =>
      installDependencies({
        root,
        runner: () => {
          called = true
          return successResult()
        },
      }),
    ).toThrow(/Staged changes are not allowed/)
    expect(called).toBe(false)

    const lockRoot = createRoot()
    setupRepo(lockRoot, makeRoot({ deps: { zod: '^4.6.7' } }))
    writeJson(
      lockRoot,
      localManifestPath,
      makeRoot({ deps: { zod: '^4.7.0' } }),
    )
    writeText(lockRoot, 'bun.lock', 'changed lock\n')
    expect(() =>
      installDependencies({
        root: lockRoot,
        runner: () => successResult(),
      }),
    ).toThrow(/bun\.lock must match HEAD/)

    const invalidRoot = createRoot()
    setupRepo(invalidRoot, makeRoot({ deps: { zod: '^4.6.7' } }))
    writeJson(
      invalidRoot,
      localManifestPath,
      makeRoot({ deps: { zod: '^4.6.7', extra: '^1.0.0' } }),
    )
    expect(() =>
      installDependencies({
        root: invalidRoot,
        runner: () => successResult(),
      }),
    ).toThrow(/Dependency addition is not allowed/)
  })

  it('stops without overwriting on index or manifest changes during install', () => {
    const root = createRoot()
    setupRepo(root, makeRoot({ deps: { zod: '^4.6.7' } }))
    const updated = makeRoot({ deps: { zod: '^4.7.0' } })
    writeJson(root, localManifestPath, updated)
    expect(() =>
      installDependencies({
        root,
        runner: () => {
          git(root, 'add', '--', localManifestPath)
          return {
            status: 1,
            stdout: '',
            stderr: 'network failure\n',
            error: undefined,
          }
        },
      }),
    ).toThrow(/Git HEAD or index changed/)
    expect(readText(root, localManifestPath)).toBe(
      `${JSON.stringify(updated, null, 2)}\n`,
    )

    const changedRoot = createRoot()
    setupRepo(changedRoot, makeRoot({ deps: { zod: '^4.6.7' } }))
    writeJson(
      changedRoot,
      localManifestPath,
      makeRoot({ deps: { zod: '^4.7.0' } }),
    )
    expect(() =>
      installDependencies({
        root: changedRoot,
        runner: () => {
          writeText(changedRoot, localManifestPath, 'external manifest\n')
          writeText(changedRoot, 'bun.lock', 'external lock\n')
          return {
            status: 1,
            stdout: '',
            stderr: 'network failure\n',
            error: undefined,
          }
        },
      }),
    ).toThrow(/changed during bun install/)
    expect(readText(changedRoot, localManifestPath)).toBe('external manifest\n')
    expect(readText(changedRoot, 'bun.lock')).toBe('external lock\n')
  })
})

describe('local dependency diagnostics', () => {
  it('classifies wait diagnostics and redacts secrets in logs', () => {
    expect(
      classifyInstallDiagnostic(
        'error: minimum-release-age rejected the package',
      ),
    ).toBe('wait')
    expect(
      classifyInstallDiagnostic('error: package was published 3 days ago'),
    ).toBe('wait')
    expect(
      classifyInstallDiagnostic(
        'error: package version is younger than the release age',
      ),
    ).toBe('wait')
    expect(
      classifyInstallDiagnostic('error: failed to resolve dependency'),
    ).toBe('general')
    expect(classifyInstallDiagnostic('')).toBe('general')
    expect(
      sanitizeLogText('https://user:pass@example.invalid/x'),
    ).not.toContain('user:pass')
    expect(sanitizeLogText('Authorization: Bearer abcdef')).not.toContain(
      'abcdef',
    )
    expect(
      sanitizeLogText('ghp_abcdefghijklmnopqrstuvwxyz123456'),
    ).not.toContain('ghp_')
  })

  it('redacts Basic authorization credentials on the same line', () => {
    for (const log of [
      'Authorization: Basic sample-basic-value',
      'authorization=basic sample-basic-value',
      'Authorization:Basic\tsample-basic-value',
    ]) {
      const sanitized = sanitizeLogText(log)
      expect(sanitized).not.toContain('sample-basic-value')
      expect(sanitized).toContain('[redacted]')
    }
  })
})
