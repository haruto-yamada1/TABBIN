import { describe, expect, it } from 'vitest'

import {
  evaluateDependencyAudit,
  splitIntroducedAdvisories,
} from './dependency-audit'

const advisory = {
  id: 1247710,
  url: 'https://github.com/advisories/GHSA-fc5q-39xc-vjpf',
  title: 'Repeated extglob ReDoS',
  severity: 'high',
  vulnerable_versions: '<=4.0.7',
}
const run = (report: unknown, status = 1) =>
  evaluateDependencyAudit({ stdout: JSON.stringify(report), status })

describe('dependency audit gate', () => {
  it('blocks the formerly exempt advisory if the registry returns it again', () => {
    const result = run({ picomatch: [advisory] })
    expect(result.blocking).toEqual([{ package: 'picomatch', ...advisory }])
    expect(result.accepted).toEqual([])
  })

  it.each([
    [
      'picomatch',
      { ...advisory, url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc' },
    ],
    ['other-package', advisory],
    ['picomatch', { ...advisory, severity: 'critical' }],
    ['picomatch', { ...advisory, vulnerable_versions: '<=4.0.8' }],
  ])('blocks unreviewed High/Critical findings for %s: %j', (name, finding) => {
    expect(run({ [name]: [finding] }).blocking).toHaveLength(1)
    expect(run({ [name]: [finding] }).accepted).toEqual([])
  })

  it('allows a clean report and reports lower severity findings', () => {
    expect(run({}, 0)).toEqual({ accepted: [], advisories: [], blocking: [] })
    const result = run({ other: [{ ...advisory, severity: 'moderate' }] })
    expect(result.blocking).toEqual([])
    expect(result.accepted).toEqual([])
    expect(result.advisories).toHaveLength(1)
  })

  it.each([
    [],
    null,
    { error: 'registry unavailable' },
    { picomatch: [{}] },
    { picomatch: [{ ...advisory, severity: 'unknown' }] },
  ])('fails closed for malformed or unrecognized reports: %j', (report) => {
    expect(() => run(report)).toThrow(
      /Invalid|invalid|Expected|expected|JSON|Unexpected/,
    )
  })

  it.each([null, 2, 7, 127])(
    'fails closed for process/registry errors: %s',
    (status) => {
      expect(() =>
        evaluateDependencyAudit({
          stdout: '{}',
          status,
        }),
      ).toThrow(/unavailable/)
    },
  )

  it.each([
    [{}, 1],
    [{ picomatch: [advisory] }, 0],
  ] as const)(
    'rejects inconsistent report/status: %j, %s',
    (report, status) => {
      expect(() => run(report, status)).toThrow(/inconsistent/)
    },
  )

  it('rejects truncated JSON even when audit exits normally', () => {
    expect(() =>
      evaluateDependencyAudit({
        stdout: '{',
        status: 1,
      }),
    ).toThrow(/Invalid|invalid|Expected|expected|JSON|Unexpected/)
  })
})

describe('PR audit: vulnerabilities introduced since the base lockfile', () => {
  const blocking = run({ picomatch: [advisory] }).blocking
  const lock = (...references: string[]) =>
    JSON.stringify({
      packages: Object.fromEntries(
        references.map((reference, index) => [`entry-${index}`, [reference]]),
      ),
    })

  it.each([
    ['unchanged version', ['picomatch@4.0.7'], ['picomatch@4.0.7']],
    [
      'another path to the same version',
      ['picomatch@4.0.7'],
      ['picomatch@4.0.7', 'picomatch@4.0.7'],
    ],
    [
      'an added safe version',
      ['picomatch@4.0.7'],
      ['picomatch@4.0.7', 'picomatch@4.0.8'],
    ],
    [
      'one of two vulnerable versions removed',
      ['picomatch@2.3.0', 'picomatch@4.0.7'],
      ['picomatch@2.3.0'],
    ],
  ])('keeps %s as pre-existing', (_name, base, head) => {
    expect(
      splitIntroducedAdvisories(blocking, lock(...base), lock(...head)),
    ).toEqual({ introduced: [], preexisting: blocking })
  })

  it.each([
    ['a new package', ['other@1.0.0'], ['picomatch@4.0.7']],
    ['a downgrade', ['picomatch@4.0.8'], ['picomatch@4.0.7']],
    [
      'a second vulnerable version',
      ['picomatch@4.0.7'],
      ['picomatch@4.0.7', 'picomatch@2.3.0'],
    ],
    [
      'a vulnerable prerelease',
      ['picomatch@4.0.8'],
      ['picomatch@4.0.7-beta.1'],
    ],
    [
      'a new git snapshot beside an existing vulnerable version',
      ['picomatch@4.0.7'],
      ['picomatch@4.0.7', 'picomatch@github:owner/picomatch#abc1234'],
    ],
    ['a package missing from the head lock', ['other@1.0.0'], ['other@1.0.0']],
  ])('blocks %s', (_name, base, head) => {
    expect(
      splitIntroducedAdvisories(blocking, lock(...base), lock(...head)),
    ).toEqual({ introduced: blocking, preexisting: [] })
  })

  it.each([
    ['a changed version', ['picomatch@4.0.7'], ['picomatch@4.0.8']],
    [
      'a new version beside an existing git snapshot',
      ['picomatch@github:owner/picomatch#abc1234'],
      ['picomatch@github:owner/picomatch#abc1234', 'picomatch@4.0.7'],
    ],
  ])(
    'treats %s as affected when the range is unreadable',
    (_name, base, head) => {
      const unreadable = run({
        picomatch: [{ ...advisory, vulnerable_versions: 'not a range' }],
      }).blocking
      expect(
        splitIntroducedAdvisories(unreadable, lock(...base), lock(...head)),
      ).toEqual({ introduced: unreadable, preexisting: [] })
    },
  )

  it.each(['', '{}', '{"packages":{"picomatch":[]}}'])(
    'fails closed for an unreadable base lockfile: %s',
    (base) => {
      expect(() =>
        splitIntroducedAdvisories(blocking, base, lock('picomatch@4.0.7')),
      ).toThrow(/JSON5|Invalid|invalid|expected/)
    },
  )
})
