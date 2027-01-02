import { execFileSync, spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import JSON5 from 'json5'
import { satisfies, valid, validRange } from 'semver'
import { z } from 'zod'

import { extractNameAndVersion } from './generate-release-provenance'
import { allowedManifestPaths } from './local-dependency-policy'
import { sanitizeLogText, writeFileAtomically } from './local-dependency-update'
import type { CommandResult } from './local-dependency-update'

/**
 * High / Critical のセキュリティ更新の lockfile だけを、7日待機の例外つきで1回解決する。
 *
 * 例外は一時ディレクトリの bunfig.toml にだけ書く。リポジトリの待機設定と
 * 除外リストは変えないため、次の解決には引き継がれない。
 */

const lockFile = 'bun.lock'
const configFile = 'bunfig.toml'
const emptyExcludes = /^minimumReleaseAgeExcludes = \[\]$/m
const releaseAge = /^minimumReleaseAge = (\d+)$/m
const blockedResolution =
  /No version matching "([^"]+)" found for specifier "([^"]+)" \(blocked by minimum-release-age/g
// 深刻度が不明な勧告や新しい区分も、例外の対象にしない。
const exceptionSeverities = new Set(['high', 'critical'])

const argumentsSchema = z.strictObject({
  advisory: z.string().regex(/^GHSA(?:-[a-z\d]{4}){3}$/),
  package: z.string().regex(/^(?:@[a-z\d._-]+\/)?[a-z\d._-]+$/),
  version: z.string().refine((version) => valid(version) === version),
})
export type SecurityLockRequest = z.infer<typeof argumentsSchema>

const advisorySchema = z.object({
  ghsa_id: z.string(),
  type: z.string(),
  withdrawn_at: z.string().nullable(),
  severity: z.string(),
  vulnerabilities: z.array(
    z.object({
      package: z.object({ ecosystem: z.string(), name: z.string() }),
      vulnerable_version_range: z.string(),
    }),
  ),
})
const registrySchema = z.object({ time: z.record(z.string(), z.string()) })
const lockSchema = z.object({
  packages: z.record(z.string(), z.tuple([z.string()]).rest(z.unknown())),
})
const declarations = z.record(z.string(), z.unknown()).optional()
const manifestSchema = z.object({
  dependencies: declarations,
  devDependencies: declarations,
  optionalDependencies: declarations,
  overrides: declarations,
})

export type LockInstaller = (
  directory: string,
) => CommandResult | Promise<CommandResult>
export type JsonRequest = (url: string) => Promise<unknown>

type WaitException = {
  package: string
  version: string
  reason: 'security-target' | 'already-locked'
  publishedAt: string
  waitEndsAt: string
}
export type SecurityLockResult = SecurityLockRequest & {
  exceptions: WaitException[]
  added: string[]
  removed: string[]
}

export const parseSecurityLockArguments = (
  argv: readonly string[],
): SecurityLockRequest => {
  const entries: [string, string][] = []
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index] ?? ''
    const name = flag.replace(/^--/, '')
    if (!flag.startsWith('--') || entries.some(([key]) => key === name)) {
      throw new Error(`Unexpected argument: ${flag}`)
    }
    entries.push([name, argv[index + 1] ?? ''])
  }
  const parsed = argumentsSchema.safeParse(Object.fromEntries(entries))
  if (!parsed.success) {
    throw new Error(
      'Usage: bun run deps:security-lock -- --advisory GHSA-xxxx-xxxx-xxxx --package <name> --version <exact version>',
    )
  }
  return parsed.data
}

/** lockfile の解決を `name@version` ごとにまとめる。 */
const readResolutions = (content: string): Map<string, Set<string>> => {
  const { packages } = lockSchema.parse(JSON5.parse<unknown>(content))
  const resolutions = new Map<string, Set<string>>()
  for (const entry of Object.values(packages)) {
    const fingerprints = resolutions.get(entry[0]) ?? new Set<string>()
    fingerprints.add(JSON.stringify(entry))
    resolutions.set(entry[0], fingerprints)
  }
  return resolutions
}

const lockedVersions = (
  resolutions: ReadonlyMap<string, unknown>,
  name: string,
): string[] =>
  [...resolutions.keys()]
    .map(extractNameAndVersion)
    .filter((entry) => entry.name === name)
    .map((entry) => entry.version)

const assertDeclared = (root: string, request: SecurityLockRequest): void => {
  const declared = allowedManifestPaths.some((file) => {
    const manifest = manifestSchema.parse(
      JSON.parse(readFileSync(path.join(root, file), 'utf8')),
    )
    return Object.values(manifest).some(
      (section) => section?.[request.package] === request.version,
    )
  })
  if (!declared) {
    throw new Error(
      `No manifest declares ${request.package} at exactly ${request.version}; apply the security update to the manifest first`,
    )
  }
}

/** 勧告が現在の版を対象とし、更新先で直ることを確かめ、脆弱な版の判定を返す。 */
const assertSecurityUpdate = (
  input: unknown,
  request: SecurityLockRequest,
  currentVersions: readonly string[],
): ((version: string) => boolean) => {
  const advisory = advisorySchema.parse(input)
  if (
    advisory.ghsa_id !== request.advisory ||
    advisory.type !== 'reviewed' ||
    advisory.withdrawn_at !== null
  ) {
    throw new Error(`${request.advisory} is not an active reviewed advisory`)
  }
  if (!exceptionSeverities.has(advisory.severity)) {
    throw new Error(
      `${request.advisory} is not High or Critical; wait for the normal release age instead`,
    )
  }
  const ranges = advisory.vulnerabilities
    .filter(
      (entry) =>
        entry.package.ecosystem === 'npm' &&
        entry.package.name === request.package,
    )
    .map((entry) => entry.vulnerable_version_range.replaceAll(',', ' '))
  if (ranges.some((range) => validRange(range) === null)) {
    throw new Error(`${request.advisory} has an unreadable version range`)
  }
  const isVulnerable = (version: string): boolean =>
    ranges.some((range) =>
      satisfies(version, range, { includePrerelease: true }),
    )
  if (!currentVersions.some(isVulnerable)) {
    throw new Error(
      `${request.advisory} does not affect the locked ${request.package}; use the normal update procedure`,
    )
  }
  if (isVulnerable(request.version)) {
    throw new Error(
      `${request.package}@${request.version} is still affected by ${request.advisory}`,
    )
  }
  return isVulnerable
}

/** Bun の版によって名前と版の並びが逆になるため、既知の名前で判定する。 */
const findBlockedPackages = (
  output: string,
  isKnown: (name: string) => boolean,
): string[] => {
  const names = [...output.matchAll(blockedResolution)].map((match) => {
    const name = match.slice(1).find(isKnown)
    if (name === undefined) {
      throw new Error(
        `A dependency outside this security update is still waiting: ${sanitizeLogText(match[0])})`,
      )
    }
    return name
  })
  return [...new Set(names)]
}

const prepareDirectory = (root: string, directory: string): void => {
  for (const file of [...allowedManifestPaths, lockFile, configFile]) {
    mkdirSync(path.dirname(path.join(directory, file)), { recursive: true })
    cpSync(path.join(root, file), path.join(directory, file))
  }
  const patches = path.join(root, 'patches')
  if (existsSync(patches)) {
    cpSync(patches, path.join(directory, 'patches'), { recursive: true })
  }
}

/** 実際に待機で止まった依存だけを除外へ加え、解決できるまで繰り返す。 */
const resolveLock = async (input: {
  directory: string
  config: string
  isKnown: (name: string) => boolean
  install: LockInstaller
  excluded?: string[]
}): Promise<{ excluded: string[]; content: string }> => {
  const { directory, config, isKnown, install, excluded = [] } = input
  writeFileSync(
    path.join(directory, configFile),
    config.replace(
      emptyExcludes,
      `minimumReleaseAgeExcludes = ${JSON.stringify(excluded)}`,
    ),
  )
  const result = await install(directory)
  if (result.status === 0 && result.error === undefined) {
    const content = readFileSync(path.join(directory, lockFile), 'utf8')
    return { excluded, content }
  }
  const output = [result.stderr, result.stdout, result.error ?? ''].join('\n')
  const blocked = findBlockedPackages(output, isKnown).filter(
    (name) => !excluded.includes(name),
  )
  if (blocked.length === 0) {
    throw new Error(`bun install failed:\n${sanitizeLogText(output.trim())}`)
  }
  return resolveLock({ ...input, excluded: [...excluded, ...blocked] })
}

/** 除外した依存は、更新対象を除いて元の版と内容のままであることを求める。 */
const assertScopedChanges = (input: {
  request: SecurityLockRequest
  excluded: readonly string[]
  before: ReadonlyMap<string, ReadonlySet<string>>
  after: ReadonlyMap<string, ReadonlySet<string>>
}): void => {
  const { request, excluded, before, after } = input
  if (!after.has(`${request.package}@${request.version}`)) {
    throw new Error(
      `The lockfile does not resolve ${request.package}@${request.version}`,
    )
  }
  for (const [reference, fingerprints] of after) {
    const { name, version } = extractNameAndVersion(reference)
    const previous = before.get(reference)
    if (previous === undefined) {
      const isTarget = name === request.package && version === request.version
      if (!isTarget && (name === request.package || excluded.includes(name))) {
        throw new Error(`The exception would also admit ${reference}`)
      }
    } else if ([...fingerprints].some((entry) => !previous.has(entry))) {
      throw new Error(`The locked contents of ${reference} changed`)
    }
  }
}

const describeExceptions = async (input: {
  request: SecurityLockRequest
  excluded: readonly string[]
  after: ReadonlyMap<string, unknown>
  waitSeconds: number
  fetchJson: JsonRequest
}): Promise<WaitException[]> => {
  const exceptions = await Promise.all(
    input.excluded.map(async (name) => {
      const { time } = registrySchema.parse(
        await input.fetchJson(
          `https://registry.npmjs.org/${encodeURIComponent(name)}`,
        ),
      )
      return lockedVersions(input.after, name).map((version) => {
        const published = Date.parse(time[version] ?? '')
        if (Number.isNaN(published)) {
          throw new TypeError(`Missing publish time for ${name}@${version}`)
        }
        return {
          package: name,
          version,
          reason:
            name === input.request.package && version === input.request.version
              ? ('security-target' as const)
              : ('already-locked' as const),
          publishedAt: new Date(published).toISOString(),
          waitEndsAt: new Date(
            published + input.waitSeconds * 1000,
          ).toISOString(),
        }
      })
    }),
  )
  return exceptions.flat()
}

export const updateSecurityLock = async (input: {
  root: string
  request: SecurityLockRequest
  install: LockInstaller
  fetchJson: JsonRequest
  now?: Date
}): Promise<SecurityLockResult> => {
  const { root, request, install, fetchJson, now = new Date() } = input
  const changed = execFileSync(
    'git',
    ['status', '--porcelain', '--', lockFile, configFile],
    { cwd: root, encoding: 'utf8' },
  )
  if (changed !== '') {
    throw new Error(`${lockFile} and ${configFile} must match HEAD`)
  }
  const config = readFileSync(path.join(root, configFile), 'utf8')
  const waitSeconds = Number(releaseAge.exec(config)?.[1])
  if (!emptyExcludes.test(config) || !(waitSeconds > 0)) {
    throw new Error(
      `${configFile} must keep the wait and an empty exclude list`,
    )
  }
  const original = readFileSync(path.join(root, lockFile), 'utf8')
  const before = readResolutions(original)
  assertDeclared(root, request)
  const isVulnerable = assertSecurityUpdate(
    await fetchJson(`https://api.github.com/advisories/${request.advisory}`),
    request,
    lockedVersions(before, request.package),
  )

  const directory = mkdtempSync(path.join(tmpdir(), 'tabbin-security-lock-'))
  try {
    prepareDirectory(root, directory)
    const { excluded, content } = await resolveLock({
      directory,
      config,
      isKnown: (name) =>
        name === request.package || lockedVersions(before, name).length > 0,
      install,
    })
    const after = readResolutions(content)
    assertScopedChanges({ request, excluded, before, after })
    // 別の依存の下に入れ子で残る版も含め、脆弱な解決が1つでもあれば書き込まない。
    const remaining = lockedVersions(after, request.package)
      .filter(isVulnerable)
      .map((version) => `${request.package}@${version}`)
    if (remaining.length > 0) {
      throw new Error(
        `${request.advisory} still affects the resolved ${remaining.join(', ')}; update the dependency that requires it first`,
      )
    }
    const exceptions = (
      await describeExceptions({
        request,
        excluded,
        after,
        waitSeconds,
        fetchJson,
      })
    ).filter((entry) => Date.parse(entry.waitEndsAt) > now.getTime())
    writeFileAtomically(path.join(root, lockFile), content, original)
    return {
      ...request,
      exceptions,
      added: [...after.keys()].filter((key) => !before.has(key)),
      removed: [...before.keys()].filter((key) => !after.has(key)),
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

const installLockOnly: LockInstaller = (directory) => {
  const result = spawnSync(
    process.execPath,
    ['install', '--lockfile-only', '--ignore-scripts'],
    {
      cwd: directory,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1' },
    },
  )
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    error: result.error?.message,
  }
}

const fetchPublicJson: JsonRequest = async (url) => {
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) {
    throw new Error(`${url} returned HTTP ${response.status}`)
  }
  return response.json()
}

const main = async (): Promise<void> => {
  const root = process.cwd()
  const request = parseSecurityLockArguments(process.argv.slice(2))
  const pinned = readFileSync(path.join(root, '.bun-version'), 'utf8').trim()
  if (process.versions.bun !== pinned) {
    // 別の版の Bun は、対象と関係のない解決まで書き換えることがある。
    throw new Error(`Run this command with Bun ${pinned}`)
  }
  const result = await updateSecurityLock({
    root,
    request,
    install: installLockOnly,
    fetchJson: fetchPublicJson,
  })
  console.log(JSON.stringify(result, null, 2))
}

if (import.meta.main) {
  try {
    await main()
  } catch (error) {
    console.error(
      sanitizeLogText(error instanceof Error ? error.message : String(error)),
    )
    process.exitCode = 1
  }
}
