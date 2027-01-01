import { spawnSync } from 'node:child_process'
import { accessSync, constants, readFileSync } from 'node:fs'

import {
  evaluateDependencyAudit,
  splitIntroducedAdvisories,
} from './dependency-audit'

// The relaxed PR mode needs an explicit flag. An environment variable alone
// must never weaken the scheduled audit or the release gate.
const introducedOnly = process.argv.includes('--introduced-only')

try {
  const baseLockPath = process.env.BASE_LOCK
  if (introducedOnly && !baseLockPath) {
    throw new Error('BASE_LOCK must point to the base commit bun.lock')
  }
  accessSync('package.json', constants.R_OK)
  accessSync('bun.lock', constants.R_OK)

  // Preserve all registry severities and apply the blocking threshold locally.
  // No CLI ignores, severity filtering, retries, or cached success are used.
  const audit = spawnSync('bun', ['audit', '--json'], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    timeout: 60_000,
  })
  if (audit.stderr) {
    process.stderr.write(audit.stderr)
  }
  if (audit.error || audit.signal) {
    throw new Error(
      'Dependency audit unavailable: process launch, signal, timeout or output limit',
    )
  }
  const result = evaluateDependencyAudit({
    stdout: audit.stdout,
    status: audit.status,
  })
  const comparison =
    introducedOnly && baseLockPath
      ? splitIntroducedAdvisories(
          result.blocking,
          readFileSync(baseLockPath, 'utf8'),
          readFileSync('bun.lock', 'utf8'),
        )
      : undefined
  // JSON escapes untrusted titles, so registry strings cannot inject workflow commands.
  console.log(JSON.stringify({ ...result, ...comparison }, null, 2))
  if (comparison) {
    if (comparison.preexisting.length) {
      console.error(
        `::warning title=Existing vulnerabilities::${comparison.preexisting.length} High/Critical advisories already exist on the base branch and do not block this PR. The scheduled audit tracks them.`,
      )
    }
    if (comparison.introduced.length) {
      console.error(
        '[security:audit] High/Critical advisories introduced by this PR block this gate.',
      )
      process.exitCode = 1
    }
  } else if (result.blocking.length) {
    console.error('[security:audit] High/Critical advisories block this gate.')
    process.exitCode = 1
  }
} catch (error) {
  console.error(
    '[security:audit] Audit unavailable or invalid:',
    error instanceof Error ? error.message : String(error),
  )
  process.exitCode = 1
}
