import { readdirSync, readFileSync } from 'node:fs'

import { assert, describe, expect, it } from 'vitest'

type RenovatePackageRule = {
  automerge?: boolean
  dependencyDashboardApproval?: boolean
  description?: string
  groupName?: string | null
  matchDatasources?: string[]
  matchDepNames?: string[]
  matchManagers?: string[]
  matchPackageNames?: string[]
  matchUpdateTypes?: string[]
  minimumGroupSize?: number
  minimumReleaseAge?: string
  schedule?: string[]
}

type RenovateConfig = {
  automerge: boolean
  dependencyDashboard: {
    enabled: boolean
    osvVulnerabilitySummary: string
  }
  enabledManagers: string[]
  extends: string[]
  ignoreScripts: boolean
  internalChecksFilter: string
  lockFileMaintenance?: unknown
  major: { dependencyDashboardApproval: boolean }
  osvVulnerabilityAlerts: boolean
  packageRules: RenovatePackageRule[]
  prBodyNotes: string[]
  prConcurrentLimit: number
  prCreation: string
  prHourlyLimit: number
  rangeStrategy: string
  rebaseWhen: string
  schedule: string[]
  separateMajorMinor: boolean
  separateMinorPatch: boolean
  timezone: string
  vulnerabilityAlerts: {
    automerge: boolean
    enabled: boolean
    labels: string[]
    vulnerabilityFixStrategy: string
  }
}

const readRepositoryFile = (path: string) => readFileSync(path, 'utf8')

const inspectTemporaryAuditExceptionExpiries = (
  policy: string,
  ignoredAdvisories: string[],
) => {
  const sectionStart = policy.indexOf('## Temporary audit exceptions')
  const sectionEnd =
    sectionStart < 0 ? -1 : policy.indexOf('\n## ', sectionStart + 1)
  const section =
    sectionStart < 0
      ? ''
      : policy.slice(sectionStart, sectionEnd < 0 ? policy.length : sectionEnd)
  const sectionLines = section.split(/\r?\n/)
  const expiryDates = ignoredAdvisories.flatMap((advisory) => {
    const recordStart = sectionLines.findIndex(
      (line) => line.startsWith('- ') && line.includes(advisory),
    )

    if (recordStart < 0) {
      return []
    }

    const nextRecordOffset = sectionLines
      .slice(recordStart + 1)
      .findIndex((line) => line.startsWith('- '))
    const recordEnd =
      nextRecordOffset < 0
        ? sectionLines.length
        : recordStart + 1 + nextRecordOffset
    const record = sectionLines.slice(recordStart, recordEnd).join('\n')
    const expiryDate = /期限: (\d{4}-\d{2}-\d{2})/.exec(record)?.[1]

    return expiryDate ? [expiryDate] : []
  })

  return {
    complete: expiryDates.length === ignoredAdvisories.length,
    expiryDates,
  }
}

describe('Renovate dependency update policy', () => {
  it('keeps routine updates reviewable and security-sensitive updates manual', () => {
    const config = JSON.parse(
      readRepositoryFile('.github/renovate.json'),
    ) as RenovateConfig

    expect(config.enabledManagers).toEqual([
      'bun',
      'bun-version',
      'custom.regex',
      'github-actions',
      'nodenv',
    ])
    expect(config.timezone).toBe('Asia/Tokyo')
    expect(config.schedule).toEqual(['before 6am on monday'])
    expect(config.automerge).toBe(false)
    expect(config.ignoreScripts).toBe(true)
    expect(config.rangeStrategy).toBe('pin')
    expect(config.separateMajorMinor).toBe(true)
    expect(config.separateMinorPatch).toBe(true)
    expect(config.major.dependencyDashboardApproval).toBe(true)
    expect(config.prConcurrentLimit).toBe(5)
    expect(config.prHourlyLimit).toBe(2)
    expect(config.prCreation).toBe('not-pending')
    expect(config.internalChecksFilter).toBe('strict')
    expect(config.rebaseWhen).toBe('behind-base-branch')
    expect(config.lockFileMaintenance).toBeUndefined()
  })

  it('enables dashboard, vulnerability, migration, and abandonment safeguards', () => {
    const config = JSON.parse(
      readRepositoryFile('.github/renovate.json'),
    ) as RenovateConfig

    expect(config.extends).toEqual(
      expect.arrayContaining([
        'config:recommended',
        'helpers:pinGitHubActionDigests',
        ':configMigration',
        'abandonments:recommended',
      ]),
    )
    expect(config.dependencyDashboard).toEqual({
      enabled: true,
      osvVulnerabilitySummary: 'all',
    })
    expect(config.osvVulnerabilityAlerts).toBe(true)
    expect(config.vulnerabilityAlerts).toEqual({
      enabled: true,
      automerge: false,
      labels: ['security'],
      vulnerabilityFixStrategy: 'lowest',
    })
    expect(config.prBodyNotes.join('\n')).toContain(
      'Dependency security review',
    )
  })

  it('waits for npm releases and isolates the canonical TypeScript compiler', () => {
    const config = JSON.parse(
      readRepositoryFile('.github/renovate.json'),
    ) as RenovateConfig
    const npmRule = config.packageRules.find((rule) =>
      rule.matchDatasources?.includes('npm'),
    )
    const nativeRule = config.packageRules.find((rule) =>
      rule.matchDepNames?.includes('typescript'),
    )

    expect(npmRule?.minimumReleaseAge).toBe('14 days')
    expect(nativeRule).toMatchObject({
      schedule: ['before 6am on the first day of the month'],
      dependencyDashboardApproval: true,
      groupName: null,
    })
  })

  it('relaxes the wait only for security updates, without a persistent exception', () => {
    const config = JSON.parse(
      readRepositoryFile('.github/renovate.json'),
    ) as RenovateConfig
    const packageJson = JSON.parse(readRepositoryFile('package.json')) as {
      scripts: Record<string, string>
    }
    const bunConfig = readRepositoryFile('bunfig.toml')

    // Renovate proposes security updates at once unless this key is set.
    expect(config.vulnerabilityAlerts).not.toHaveProperty('minimumReleaseAge')
    expect(bunConfig).toMatch(/^minimumReleaseAge = 604800$/m)
    expect(bunConfig).toMatch(/^minimumReleaseAgeExcludes = \[\]$/m)
    expect(packageJson.scripts['deps:security-lock']).toBe(
      'bun tools/scripts/security-lock-update.ts',
    )
    const procedure = readRepositoryFile(
      'docs/maintenance/dependency-updates.md',
    )
    expect(procedure).toContain('bun run deps:security-lock -- --advisory')
    expect(procedure).toContain('深刻度が High / Critical の勧告だけ')
    expect(procedure).toContain('別のブランチや PR は作らない')
    expect(procedure).toContain('この手順を使うのに、毎回の承認は不要')
  })

  it('runs a blocking high-severity Bun audit in CI', () => {
    const packageJson = JSON.parse(readRepositoryFile('package.json')) as {
      scripts: Record<string, string>
      trustedDependencies?: string[]
    }
    const ciWorkflow = readRepositoryFile('.github/workflows/ci.yml')

    expect(packageJson.scripts['security:audit']).toBe(
      'bun run verify:security-audit-policy && bun run verify:node-forge-backport && bun tools/scripts/run-security-audit.ts',
    )
    expect(packageJson.scripts['verify:node-forge-backport']).toBe(
      'bun tools/scripts/verify-node-forge-backport.ts',
    )
    expect(packageJson.trustedDependencies).toEqual(expect.any(Array))
    expect(ciWorkflow).toContain('run: bun run security:audit')
  })

  it('records the picomatch advisory withdrawal in the release policy', () => {
    const releasePolicy = readRepositoryFile('docs/release.md')
    expect(releasePolicy).toContain('GHSA-fc5q-39xc-vjpf')
    expect(releasePolicy).toContain('2026-11-18 15:38 UTC')
  })

  it('requires each ignored advisory to own its expiry date', () => {
    const ignoredAdvisories = ['GHSA-aaaa-bbbb-cccc', 'GHSA-dddd-eeee-ffff']
    const policy = [
      '## Unrelated maintenance deadline',
      '期限: 2099-12-31',
      '## Temporary audit exceptions',
      '- `GHSA-aaaa-bbbb-cccc`: first exception',
      '  期限: 2099-12-31',
      '- `GHSA-dddd-eeee-ffff`: second exception without an expiry',
    ].join('\n')

    expect(
      inspectTemporaryAuditExceptionExpiries(policy, ignoredAdvisories)
        .complete,
    ).toBe(false)
  })

  it('collects one expiry date from each ignored advisory record', () => {
    const ignoredAdvisories = ['GHSA-aaaa-bbbb-cccc', 'GHSA-dddd-eeee-ffff']
    const policy = [
      '## Temporary audit exceptions',
      '- `GHSA-aaaa-bbbb-cccc`: first exception',
      '  期限: 2099-12-30',
      '- `GHSA-dddd-eeee-ffff`: second exception',
      '  期限: 2099-12-31',
      '## Unrelated maintenance deadline',
      '期限: 2000-01-01',
    ].join('\n')

    expect(
      inspectTemporaryAuditExceptionExpiries(policy, ignoredAdvisories),
    ).toEqual({
      complete: true,
      expiryDates: ['2099-12-30', '2099-12-31'],
    })
  })

  it('pins external Actions and leaves Renovate branch updates to Renovate', () => {
    const workflowPaths = [
      '.github/workflows/ci.yml',
      '.github/workflows/react-doctor.yml',
    ]
    const workflows = workflowPaths.map(readRepositoryFile).join('\n')
    const externalActionReferences = [
      ...workflows.matchAll(/uses: ([^\s@]+)@([^\s]+)/g),
    ]

    expect(externalActionReferences.length).toBeGreaterThan(0)
    for (const [, action, reference] of externalActionReferences) {
      assert.isDefined(action)
      expect(reference, `${action} must use a full commit SHA`).toMatch(
        /^[0-9a-f]{40}$/,
      )
    }

    const workflowDirectory = '.github/workflows'
    const allWorkflows = readdirSync(workflowDirectory).filter((file) =>
      /\.ya?ml$/u.test(file),
    )

    expect(allWorkflows).toContain('ci.yml')
    for (const file of allWorkflows) {
      // REST / GraphQL / gh CLI のいずれでも PR ブランチを更新しない。
      expect(
        readRepositoryFile(`${workflowDirectory}/${file}`),
        `${file} must not update pull request branches`,
      ).not.toMatch(/updateBranch|update-branch|updatePullRequestBranch/u)
    }
  })

  it('requires dashboard approval and disables automerge for Node and Bun runtime updates', () => {
    const config = JSON.parse(
      readRepositoryFile('.github/renovate.json'),
    ) as RenovateConfig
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

  it('does not persist credentials in checkout steps', () => {
    const workflowPaths = [
      '.github/workflows/ci.yml',
      '.github/workflows/react-doctor.yml',
    ]
    const checkoutSteps = workflowPaths.flatMap((path) =>
      readRepositoryFile(path)
        .split('- uses: actions/checkout@')
        .slice(1)
        .map((section) => section.split('\n      - ')[0]),
    )

    expect(checkoutSteps.length).toBeGreaterThan(0)
    for (const checkoutStep of checkoutSteps) {
      expect(checkoutStep).toContain('persist-credentials: false')
    }
  })
})
