import { describe, expect, it } from 'vitest'

import { parseLineage, resolveLineage } from './coverage-lineage.ts'
import type { Lineage } from './coverage-lineage.ts'
import { validatePolicies } from './coverage.ts'

const storage = 'src/lib/storage/a.ts'
const background = 'src/lib/background/a.ts'
const backup = 'src/features/options/lib/import-export/a.ts'
const aiChat = 'src/features/ai-chat/lib/a.ts'
const i18n = 'src/features/i18n/a.ts'
const domain = 'src/contexts/saved-tabs/domain/a.ts'
const application = 'src/contexts/saved-tabs/application/a.ts'
const persistence = 'src/contexts/saved-tabs/infrastructure/persistence/a.ts'
const presentation = 'src/contexts/saved-tabs/presentation/a.ts'

const origins = {
  storage: [storage],
  background: [background],
  'import-export': [backup],
  'ai-chat': [aiChat],
  i18n: [i18n],
  'saved-tabs-domain': [domain],
  'saved-tabs-application': [application],
  'saved-tabs-persistence': [persistence],
  'saved-tabs-presentation': [presentation],
}
const files = Object.values(origins).flat()
const baseline: Lineage = { origins, successors: {} }
const target = 'src/platform/merged.ts'
const split = 'src/platform/extracted.ts'
const withoutDomain = files.filter((file) => file !== domain)

describe('protected coverage source lineage', () => {
  it('accepts the full recorded inventory without migration', () => {
    expect(resolveLineage(baseline, files, []).diagnostics).toEqual([])
  })

  it('rejects disappearing origins even if other legacy files remain', () => {
    const extra = 'src/contexts/saved-tabs/domain/b.ts'
    const ledger = {
      ...baseline,
      origins: { ...origins, 'saved-tabs-domain': [domain, extra] },
    }
    const result = resolveLineage(ledger, [...withoutDomain, extra], [])
    expect(result.diagnostics.map((entry) => entry.message)).toEqual([
      `Missing successor for ${domain}`,
    ])
  })

  it('requires new protected files to be enrolled for future moves', () => {
    const extra = 'src/lib/storage/b.ts'
    const result = resolveLineage(baseline, [...files, extra], [])
    expect(result.diagnostics.map((entry) => entry.message)).toEqual([
      `storage: ${extra}`,
    ])
  })

  it('keeps every extracted successor, including when the origin remains', () => {
    const ledger = {
      ...baseline,
      successors: { [domain]: [target, split] },
    }
    const result = resolveLineage(ledger, [...files, target, split], [])
    expect(result.diagnostics).toEqual([])
    const policy = result.policies.find(
      (entry) => entry.id === 'saved-tabs-domain',
    )
    expect(policy?.patterns).toEqual([
      'src/contexts/saved-tabs/domain/**',
      target,
      split,
    ])
  })

  it('keeps the original floor after a complete cross-layer move', () => {
    const ledger = { ...baseline, successors: { [domain]: [target] } }
    const result = resolveLineage(ledger, [...withoutDomain, target], [])
    expect(result.diagnostics).toEqual([])
    const policies = result.policies.filter(
      (entry) => entry.id === 'saved-tabs-domain',
    )
    const global = { statements: 90, branches: 85, functions: 90, lines: 90 }
    const floor = { statements: 92, branches: 85, functions: 95, lines: 92 }
    expect(
      validatePolicies({ ...global, [target]: floor }, [target], policies),
    ).toEqual([])
    expect(validatePolicies(global, [target], policies)).toEqual([
      {
        code: 'coverage-policy-uncovered',
        path: 'vitest.ci.config.ts',
        message: `policy saved-tabs-domain pattern ${target} has files but no threshold entry`,
      },
    ])
  })

  it('requires every metric from both cohorts after a merge', () => {
    const ledger = {
      ...baseline,
      successors: { [domain]: [target], [application]: [target] },
    }
    const result = resolveLineage(ledger, [...files, target], [])
    expect(result.diagnostics).toEqual([])
    const policies = result.policies.filter((entry) =>
      entry.patterns.includes(target),
    )
    const global = { statements: 90, branches: 85, functions: 90, lines: 90 }
    const appFloor = { statements: 93, branches: 86, functions: 94, lines: 93 }
    const domainFloor = {
      statements: 92,
      branches: 85,
      functions: 95,
      lines: 92,
    }
    expect(
      validatePolicies({ ...global, [target]: appFloor }, [target], policies),
    ).toEqual([
      {
        code: 'coverage-floor',
        path: 'vitest.ci.config.ts',
        message: `${target} functions must be at least 95`,
      },
    ])
    const domainDiagnostics = validatePolicies(
      { ...global, [target]: domainFloor },
      [target],
      policies,
    )
    expect(domainDiagnostics.map((entry) => entry.message)).toEqual([
      `${target} statements must be at least 93`,
      `${target} branches must be at least 86`,
      `${target} lines must be at least 93`,
    ])
    expect(
      validatePolicies(
        { ...global, [target]: { ...appFloor, functions: 95 } },
        [target],
        policies,
      ),
    ).toEqual([])
  })

  it('rejects excluded and absent successors and excluded original files', () => {
    const ledger = {
      ...baseline,
      successors: { [domain]: [target, split] },
    }
    const result = resolveLineage(ledger, [...files, target], [target, domain])
    expect(result.diagnostics.map((entry) => entry.message)).toEqual([
      `Excluded origin: ${domain}`,
      `Invalid successor ${domain} -> ${target}`,
      `Invalid successor ${domain} -> ${split}`,
    ])
  })

  it('rejects successors in hidden directories excluded by Vitest', () => {
    const hidden = 'src/components/ui/.internal/analytics.ts'
    const ledger = { ...baseline, successors: { [storage]: [hidden] } }
    const migrated = [...files.filter((file) => file !== storage), hidden]
    expect(
      resolveLineage(ledger, migrated, [
        'src/components/ui/**',
      ]).diagnostics.map((entry) => entry.message),
    ).toEqual([`Invalid successor ${storage} -> ${hidden}`])
  })

  it('requires a new successor when an earlier successor moves again', () => {
    const ledger = { ...baseline, successors: { [domain]: [target] } }
    expect(
      resolveLineage(ledger, [...withoutDomain, split], []).diagnostics.map(
        (entry) => entry.message,
      ),
    ).toEqual([`Invalid successor ${domain} -> ${target}`])
    expect(
      resolveLineage(
        { ...baseline, successors: { [domain]: [split] } },
        [...withoutDomain, split],
        [],
      ).diagnostics,
    ).toEqual([])
  })

  it('rejects unknown origin and invalid paths at the input boundary', () => {
    const ledger = {
      ...baseline,
      successors: { 'src/lib/unknown.ts': [target] },
    }
    expect(
      resolveLineage(ledger, [...files, target], []).diagnostics.map(
        (entry) => entry.code,
      ),
    ).toEqual(['coverage-lineage-origin'])
    expect(() =>
      parseLineage({
        version: 1,
        origins,
        successors: { [domain]: ['src/platform/**'] },
      }),
    ).toThrow('Invalid or duplicate source paths')
    expect(() =>
      parseLineage({ version: 1, origins, successors: { [domain]: [] } }),
    ).toThrow('Invalid or duplicate source paths')
  })
})
