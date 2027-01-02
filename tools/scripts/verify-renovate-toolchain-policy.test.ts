import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

const readRepositoryFile = (path: string): string => readFileSync(path, 'utf8')
const pinnedBunVersion = readRepositoryFile('.bun-version').trim()

type RenovatePackageRule = {
  automerge?: boolean
  dependencyDashboardApproval?: boolean
  description?: string
  groupName?: string | null
  matchDatasources?: string[]
  matchManagers?: string[]
  matchPackageNames?: string[]
  matchUpdateTypes?: string[]
  minimumGroupSize?: number
  minimumReleaseAge?: string
  schedule?: string[]
}

type RenovateCustomManager = {
  customType: string
  description?: string
  managerFilePatterns: string[]
  matchStrings: string[]
  depNameTemplate: string
  packageNameTemplate?: string
  datasourceTemplate?: string
  versioningTemplate?: string
  autoReplaceStringTemplate?: string
}

type RenovateConfig = {
  enabledManagers: string[]
  packageRules: RenovatePackageRule[]
  customManagers: RenovateCustomManager[]
  postUpgradeTasks?: unknown
}

const parseJobBlocks = (workflow: string): string[][] => {
  const lines = workflow.split('\n')
  const jobs: string[][] = []
  let inJobs = false
  let currentJob: string[] = []

  for (const line of lines) {
    if (line.startsWith('jobs:')) {
      inJobs = true
      continue
    }
    if (!inJobs) {
      continue
    }
    if (/^ {2}\S+:/.test(line)) {
      if (currentJob.length > 0) {
        jobs.push(currentJob)
      }
      currentJob = [line]
    } else if (currentJob.length > 0) {
      currentJob.push(line)
    }
  }

  if (currentJob.length > 0) {
    jobs.push(currentJob)
  }

  return jobs
}

const assertVerifierBeforeInstall = (workflow: string): void => {
  const jobs = parseJobBlocks(workflow)
  expect(
    jobs.length,
    'CI workflow must contain at least one job',
  ).toBeGreaterThan(0)

  for (const job of jobs) {
    // A pure shell result gate has no checkout or Bun dependency to install.
    // Any checkout, setup, or Bun command still requires the full toolchain gate.
    if (!job.some((line) => /uses:|\bbun\b/.test(line))) {
      continue
    }
    const npmBootstrap =
      'npm install --global --prefix "$RUNNER_TEMP/bun-toolchain"'
    const setupBunIndex = job.findIndex(
      (line) =>
        line.includes('uses: oven-sh/setup-bun') || line.includes(npmBootstrap),
    )
    if (job[setupBunIndex]?.includes(npmBootstrap)) {
      const commands = job.join('\n')
      expect(
        commands,
        'npm bootstrap must read the canonical Bun version',
      ).toContain('ci_bun_version="$(cat .bun-version)"')
      expect(
        commands,
        'npm bootstrap must install that exact Bun version',
      ).toContain('"bun@$ci_bun_version"')
      expect(
        commands,
        'npm bootstrap must expose its isolated binary',
      ).toContain('"$RUNNER_TEMP/bun-toolchain/bin" >> "$GITHUB_PATH"')
      const setupNodeIndex = job.findIndex((line) =>
        line.includes('uses: actions/setup-node'),
      )
      expect(
        setupNodeIndex,
        'npm bootstrap must have Node',
      ).toBeGreaterThanOrEqual(0)
      expect(setupNodeIndex).toBeLessThan(setupBunIndex)
    }
    const verifierIndex = job.findIndex((line) =>
      line.includes('run: bun run verify:toolchain-versions'),
    )
    const installIndex = job.findIndex((line) =>
      line.includes('run: bun install --frozen-lockfile'),
    )

    expect(setupBunIndex, 'every job must set up Bun').toBeGreaterThanOrEqual(0)
    expect(
      verifierIndex,
      'every job must run the toolchain verifier',
    ).toBeGreaterThanOrEqual(0)
    expect(
      installIndex,
      'every job must install dependencies',
    ).toBeGreaterThanOrEqual(0)
    expect(
      verifierIndex,
      'verifier must run before frozen install',
    ).toBeLessThan(installIndex)
    expect(
      setupBunIndex,
      'Bun must be installed before verification',
    ).toBeLessThan(verifierIndex)
  }
}

describe('Renovate toolchain update automation policy', () => {
  const config = JSON.parse(
    readRepositoryFile('.github/renovate.json'),
  ) as RenovateConfig

  it('enables custom regex manager for package.json sync', () => {
    expect(config.enabledManagers).toContain('custom.regex')
  })

  it('uses Renovate native managers for version files and custom regex managers for package.json sync', () => {
    expect(config.enabledManagers).toEqual(
      expect.arrayContaining(['bun-version', 'custom.regex', 'nodenv']),
    )

    const nodeManager = config.customManagers.find(
      (manager) =>
        manager.description ===
        'Sync Node runtime version into package.json engines.node',
    )
    const bunEnginesManager = config.customManagers.find(
      (manager) =>
        manager.description ===
        'Sync Bun runtime version into package.json engines.bun',
    )
    const bunPackageManager = config.customManagers.find(
      (manager) =>
        manager.description ===
        'Sync Bun runtime version into package.json packageManager',
    )

    expect(nodeManager).toEqual(
      expect.objectContaining({
        customType: 'regex',
        depNameTemplate: 'node',
        datasourceTemplate: 'node-version',
        versioningTemplate: 'node',
      }),
    )
    expect(nodeManager?.packageNameTemplate).toBeUndefined()
    expect(bunEnginesManager).toEqual(
      expect.objectContaining({
        customType: 'regex',
        depNameTemplate: 'bun',
        packageNameTemplate: 'bun',
        datasourceTemplate: 'npm',
        versioningTemplate: 'npm',
      }),
    )
    expect(bunPackageManager).toEqual(
      expect.objectContaining({
        customType: 'regex',
        depNameTemplate: 'bun',
        packageNameTemplate: 'bun',
        datasourceTemplate: 'npm',
        versioningTemplate: 'npm',
      }),
    )
  })

  it('matches the actual package.json engines.node value with the Node custom regex manager', () => {
    const packageJson = readRepositoryFile('package.json')
    const manager = config.customManagers.find(
      (candidate) =>
        candidate.description ===
        'Sync Node runtime version into package.json engines.node',
    )
    const match = new RegExp(manager?.matchStrings[0] ?? '').exec(packageJson)

    expect(manager?.matchStrings[0]).toContain('(?<currentValue>')
    expect(match?.groups?.currentValue).toBe('24.x')
    expect(manager?.datasourceTemplate).toBe('node-version')
    expect(manager?.versioningTemplate).toBe('node')
    expect(manager?.autoReplaceStringTemplate).toBe(
      '"node": "{{{newMajor}}}.x"',
    )
  })

  it('matches the actual package.json engines.bun value with the Bun custom regex manager', () => {
    const packageJson = readRepositoryFile('package.json')
    const manager = config.customManagers.find(
      (candidate) =>
        candidate.description ===
        'Sync Bun runtime version into package.json engines.bun',
    )
    const match = new RegExp(manager?.matchStrings[0] ?? '').exec(packageJson)

    expect(match?.groups?.currentValue).toBe(pinnedBunVersion)
    expect(manager?.datasourceTemplate).toBe('npm')
    expect(manager?.versioningTemplate).toBe('npm')
    expect(manager?.autoReplaceStringTemplate).toBe('"bun": "{{{newVersion}}}"')
  })

  it('matches the actual package.json packageManager value with the Bun custom regex manager', () => {
    const packageJson = readRepositoryFile('package.json')
    const manager = config.customManagers.find(
      (candidate) =>
        candidate.description ===
        'Sync Bun runtime version into package.json packageManager',
    )
    const match = new RegExp(manager?.matchStrings[0] ?? '').exec(packageJson)

    expect(match?.groups?.currentValue).toBe(pinnedBunVersion)
    expect(manager?.datasourceTemplate).toBe('npm')
    expect(manager?.versioningTemplate).toBe('npm')
    expect(manager?.autoReplaceStringTemplate).toBe(
      '"packageManager": "bun@{{{newVersion}}}"',
    )
  })

  it('reads the Bun version from .bun-version instead of hardcoding it in tools', () => {
    const escapedVersion = pinnedBunVersion.replaceAll('.', String.raw`\.`)
    const sources = execFileSync(
      'git',
      ['ls-files', '--', 'tools/*.ts', 'tools/*.mjs', '*.config.ts'],
      { encoding: 'utf8' },
    )
      .split('\n')
      .filter((file) => file !== '' && !/\.test\.\w+$/.test(file))

    expect(sources).toContain('tools/codex-issues/runner.ts')
    expect(
      sources.filter((file) => {
        const source = readRepositoryFile(file)
        return (
          source.includes(pinnedBunVersion) || source.includes(escapedVersion)
        )
      }),
    ).toEqual([])
  })

  it('captures currentValue in every custom manager match string', () => {
    for (const manager of config.customManagers) {
      for (const matchString of manager.matchStrings) {
        expect(matchString).toContain('(?<currentValue>')
      }
    }
  })

  it('uses only safe triple-brace templates with no zero-width characters', () => {
    for (const manager of config.customManagers) {
      const template = manager.autoReplaceStringTemplate ?? ''
      expect(template).not.toContain('&#8203;')
      expect(template).not.toContain('\u200B')
      expect(template).toMatch(/\{\{\{\w+\}\}\}/)
    }
  })

  it('groups Node and Bun runtime updates with dashboard approval, no automerge, and minimumGroupSize', () => {
    const nodeRule = config.packageRules.find(
      (rule) => rule.description === 'Group Node runtime updates',
    )
    const bunRule = config.packageRules.find(
      (rule) => rule.description === 'Group Bun runtime updates',
    )

    expect(nodeRule).toEqual({
      description: 'Group Node runtime updates',
      matchManagers: ['nodenv', 'custom.regex'],
      matchDatasources: ['node-version'],
      groupName: 'Node runtime',
      dependencyDashboardApproval: true,
      automerge: false,
      minimumGroupSize: 2,
    })
    expect(bunRule).toEqual({
      description: 'Group Bun runtime updates',
      matchManagers: ['bun-version', 'custom.regex'],
      matchDatasources: ['npm'],
      matchPackageNames: ['bun'],
      groupName: 'Bun runtime',
      dependencyDashboardApproval: true,
      automerge: false,
      minimumGroupSize: 3,
    })
  })

  it('does not rely on postUpgradeTasks for package metadata sync', () => {
    expect(config).not.toHaveProperty('postUpgradeTasks')
  })

  it('does not rely on a write-capable sync workflow for package metadata sync', () => {
    expect(() =>
      readRepositoryFile('.github/workflows/sync-renovate-toolchain.yml'),
    ).toThrow('ENOENT')
  })

  it('runs verify:toolchain-versions before dependencies in every toolchain job', () => {
    const ciWorkflow = readRepositoryFile('.github/workflows/ci.yml')
    expect(ciWorkflow).toContain('run: bun run verify:toolchain-versions')
    assertVerifierBeforeInstall(ciWorkflow)
  })

  it('permits a pure shell result gate without a dependency install', () => {
    expect(() =>
      assertVerifierBeforeInstall(`
jobs:
  results:
    steps:
      - run: test "$RESULT" = success
    `),
    ).not.toThrow()
  })

  it('rejects a Bun job without setup, verification or frozen installation', () => {
    expect(() =>
      assertVerifierBeforeInstall(`
jobs:
  tests:
    steps:
      - run: bun run test
    `),
    ).toThrow(/every job must set up Bun/)
  })

  it('fails when the toolchain verifier runs after dependency installation', () => {
    const reverseCiWorkflow = `
jobs:
  dummy:
    name: Dummy
    runs-on: ubuntu-latest
    steps:
      - name: Install dependencies
        run: bun install --frozen-lockfile
      - name: Verify toolchain versions
        run: bun run verify:toolchain-versions
      - name: Set up Bun
        uses: oven-sh/setup-bun@foo
        with:
          bun-version-file: '.bun-version'
    `
    expect(reverseCiWorkflow).toContain('bun install --frozen-lockfile')
    expect(() => assertVerifierBeforeInstall(reverseCiWorkflow)).toThrow(
      /verifier must run before frozen install/,
    )
  })

  it('accepts npm bootstrap only when it keeps the pinned version and verifier order', () => {
    const npmBootstrapWorkflow = `
jobs:
  visual:
    steps:
      - uses: actions/setup-node@foo
        with:
          node-version-file: '.node-version'
      - run: |
          ci_bun_version="$(cat .bun-version)"
          npm install --global --prefix "$RUNNER_TEMP/bun-toolchain" \\
            --no-audit --no-fund "bun@$ci_bun_version"
          printf '%s\\n' "$RUNNER_TEMP/bun-toolchain/bin" >> "$GITHUB_PATH"
      - run: bun run verify:toolchain-versions
      - run: bun install --frozen-lockfile
    `
    expect(() =>
      assertVerifierBeforeInstall(npmBootstrapWorkflow),
    ).not.toThrow()
    expect(() =>
      assertVerifierBeforeInstall(
        npmBootstrapWorkflow.replace('cat .bun-version', 'printf latest'),
      ),
    ).toThrow(/canonical Bun version/)
    expect(() =>
      assertVerifierBeforeInstall(
        npmBootstrapWorkflow.replace('"bun@$ci_bun_version"', 'bun@latest'),
      ),
    ).toThrow(/that exact Bun version/)
  })

  it('matches all required package.json version sources for runtime sync', () => {
    const descriptions = config.customManagers.map(
      (manager) => manager.description,
    )
    expect(descriptions).toContain(
      'Sync Node runtime version into package.json engines.node',
    )
    expect(descriptions).toContain(
      'Sync Bun runtime version into package.json engines.bun',
    )
    expect(descriptions).toContain(
      'Sync Bun runtime version into package.json packageManager',
    )
  })
})
