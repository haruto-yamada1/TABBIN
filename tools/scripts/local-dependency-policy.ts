import { readFileSync } from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { gt, minVersion, satisfies, valid } from 'semver'

import { verifyNodeForgeReleaseBinding } from './node-forge-release-policy'
import { verifyToolchainVersions } from './verify-toolchain-versions'

export const localManifestPath = 'package.json'
export const legacyManifestPath = 'tools/legacy-tooling/package.json'
export const allowedManifestPaths = [
  localManifestPath,
  legacyManifestPath,
] as const
export type ManifestPath = (typeof allowedManifestPaths)[number]
export const protectedPaths = [...allowedManifestPaths, 'bun.lock'] as const
export type ProtectedPath = (typeof protectedPaths)[number]
const scopes = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
] as const
type Scope = (typeof scopes)[number]
export type JsonObject = Record<string, unknown>
export type DependencyLine = { scope: Scope; name: string; spec: string }
export type DependencyChange = {
  scope: Scope
  name: string
  from: string
  to: string
}
export type DependencyDecision = {
  line: DependencyLine
  version: string | undefined
  reason: string | undefined
}
type Range = { operator: '^' | '~'; version: string; major: number }
type Analyzed = {
  manifest: JsonObject
  lines: DependencyLine[]
  directOverrides: Set<string>
  patches: Map<string, string>
}

export const isRecord = (value: unknown): value is JsonObject =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null)

const skipPolicies = [
  [
    'held-license (MPL-2.0)',
    ['@axe-core/playwright', 'web-ext'],
    'MPL-2.0 transitive dependency',
  ],
  [
    'manual-review',
    ['oxlint', 'oxlint-tsgolint'],
    'review peer dependency range together',
  ],
] as const

export const synchronizedGroups = [
  ['vitest', /^(?:vitest|@vitest\/)/],
  ['playwright', /^(?:playwright|@playwright\/test)$/],
  ['storybook', /^(?:storybook|eslint-plugin-storybook|@storybook\/)/],
  ['react', /^(?:react|react-dom)$/],
  ['react-types', /^@types\/react(?:-dom)?$/],
  ['tailwindcss', /^(?:tailwindcss|@tailwindcss\/vite)$/],
] as const

const stablePattern = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/
const packagePattern = /^(?:@[^/\s@]+\/)?[^/\s@]+$/
const scopeSet = new Set<string>(scopes)
const isStable = (value: string): boolean =>
  stablePattern.test(value) && valid(value) === value

export const parseNormalRange = (spec: string): Range | undefined => {
  const [, operator, version] = /^([\^~])(.+)$/.exec(spec) ?? []
  if (
    (operator !== '^' && operator !== '~') ||
    !version ||
    !isStable(version)
  ) {
    return undefined
  }
  return { operator, version, major: Number(version.split('.')[0]) }
}

export const isAllowedNormalUpdate = (from: string, to: string): boolean => {
  const current = parseNormalRange(from)
  const next = parseNormalRange(to)
  return (
    current !== undefined &&
    next !== undefined &&
    current.operator === next.operator &&
    current.major === next.major &&
    satisfies(next.version, from) &&
    gt(next.version, current.version)
  )
}

export const parseManifestObject = (
  text: string,
  label: string,
): JsonObject => {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new TypeError(`${label} is not valid JSON`)
  }
  if (!isRecord(parsed)) {
    throw new TypeError(`${label} must be a JSON object`)
  }
  return parsed
}

const section = (
  manifest: JsonObject,
  scope: Scope,
  label = '',
): JsonObject | undefined => {
  const value = manifest[scope]
  if (value === undefined) {
    return undefined
  }
  if (!isRecord(value)) {
    throw new TypeError(`${label}${scope} is not an object`)
  }
  return value
}

const readLines = (manifest: JsonObject): DependencyLine[] =>
  scopes.flatMap((scope) => {
    const value = section(manifest, scope)
    if (value === undefined) {
      return []
    }
    return Object.entries(value).map(([name, spec]) => {
      if (typeof spec !== 'string') {
        throw new TypeError(`${scope}.${name} must be a string`)
      }
      return { scope, name, spec }
    })
  })

const readPatches = (manifest: JsonObject): Map<string, string> => {
  const raw = manifest.patchedDependencies
  const patches = new Map<string, string>()
  if (raw === undefined) {
    return patches
  }
  if (!isRecord(raw)) {
    throw new TypeError('patchedDependencies is not an object')
  }
  for (const [key, patchPath] of Object.entries(raw)) {
    const at = key.lastIndexOf('@')
    const name = key.slice(0, at)
    const version = key.slice(at + 1)
    if (
      typeof patchPath !== 'string' ||
      !patchPath.trim() ||
      at <= 0 ||
      !packagePattern.test(name) ||
      !isStable(version)
    ) {
      throw new TypeError(`patchedDependencies entry is invalid: ${key}`)
    }
    if (patches.has(name)) {
      throw new Error(
        `patchedDependencies declares multiple versions for ${name}`,
      )
    }
    patches.set(name, version)
  }
  return patches
}

const exactVersion = (
  lines: readonly DependencyLine[],
  label: string,
): string | undefined => {
  if (lines.length === 0) {
    return undefined
  }
  const versions = new Set(lines.map(({ spec }) => spec))
  const version = [...versions][0]
  if (versions.size !== 1 || !version || !isStable(version)) {
    throw new Error(`${label} must use one exact version`)
  }
  return version
}

const validateStrykerPair = (
  lines: readonly DependencyLine[],
  patches: ReadonlyMap<string, string>,
): void => {
  const core = exactVersion(
    lines.filter(({ name }) => name === '@stryker-mutator/core'),
    'Stryker core',
  )
  const runner = exactVersion(
    lines.filter(({ name }) => name === '@stryker-mutator/vitest-runner'),
    'Stryker vitest-runner',
  )
  if (core && runner && core !== runner) {
    throw new Error(
      'Stryker core and vitest-runner must use the same exact version',
    )
  }
  const runnerPatch = patches.get('@stryker-mutator/vitest-runner')
  if (core && runnerPatch && core !== runnerPatch) {
    throw new Error(
      `Stryker core ${core} must match patched vitest-runner ${runnerPatch}`,
    )
  }
}

export const analyzeManifest = (input: unknown): Analyzed => {
  if (!isRecord(input)) {
    throw new TypeError('manifest must be a JSON object')
  }
  const lines = readLines(input)
  const patches = readPatches(input)
  const rawOverrides = input.overrides
  if (rawOverrides !== undefined && !isRecord(rawOverrides)) {
    throw new TypeError('overrides is not an object')
  }
  const overrides = rawOverrides ?? {}
  const directOverrides = new Set<string>()
  for (const { name, spec } of lines) {
    if (!Object.hasOwn(overrides, name)) {
      continue
    }
    const override = overrides[name]
    if (typeof override !== 'string') {
      throw new TypeError(`override for ${name} must be a string`)
    }
    if (isStable(override) && minVersion(spec)?.version !== override) {
      throw new Error(
        `Direct dependency ${name} (${spec}) does not match its exact override ${override}`,
      )
    }
    directOverrides.add(name)
  }
  for (const [name, version] of patches) {
    if (lines.some((line) => line.name === name && line.spec !== version)) {
      throw new Error(
        `Patched dependency ${name} declaration must match patch version ${version}`,
      )
    }
    if (Object.hasOwn(overrides, name) && overrides[name] !== version) {
      throw new Error(
        `Override for patched dependency ${name} must match patch version ${version}`,
      )
    }
  }
  validateStrykerPair(lines, patches)
  return { manifest: input, lines, directOverrides, patches }
}

const skipReason = (
  analyzed: Analyzed,
  { name, spec }: DependencyLine,
): string | undefined => {
  for (const [code, packages, detail] of skipPolicies) {
    if (packages.some((item) => item === name)) {
      return `${code} for ${name}: ${detail}`
    }
  }
  const patch = analyzed.patches.get(name)
  if (patch !== undefined) {
    return `patched-dependency: ${name} stays at ${patch}`
  }
  if (analyzed.directOverrides.has(name)) {
    return `override: direct dependency ${name} is pinned by overrides`
  }
  if (valid(spec) !== null) {
    return `exact-pin: ${name}@${spec} is outside normal updates`
  }
  if (parseNormalRange(spec) === undefined) {
    return `unsupported-range: ${name}@${spec} is not a stable ^ or ~ range`
  }
  return undefined
}

export const classifyManifest = (analyzed: Analyzed): DependencyDecision[] => {
  const decisions: DependencyDecision[] = analyzed.lines.map((line) => ({
    line,
    version:
      parseNormalRange(line.spec)?.version ??
      (isStable(line.spec) ? line.spec : undefined),
    reason: skipReason(analyzed, line),
  }))
  for (const [id, pattern] of synchronizedGroups) {
    const members = decisions.filter(({ line }) => pattern.test(line.name))
    const blocked = members.filter(({ reason }) => reason !== undefined)
    if (blocked.length > 0) {
      const names = [
        ...new Set(blocked.map(({ line }) => line.name)),
      ].toSorted()
      const reason = `group-held (${id}): ${names.join(', ')} cannot update normally`
      for (const member of members) {
        member.reason ??= reason
      }
      continue
    }
    const versions = new Set(members.map(({ version }) => version ?? ''))
    if (versions.size > 1) {
      const reason = `group-baseline-mismatch (${id}): members use ${[...versions].toSorted().join(', ')}`
      for (const member of members) {
        member.reason = reason
      }
    }
  }
  return decisions
}

const readRootFile = (root: string, relativePath: string): string => {
  try {
    return readFileSync(path.join(root, relativePath), 'utf8')
  } catch {
    throw new Error(`Unable to read ${relativePath}`)
  }
}

export const validateManifestPolicy = (input: {
  root: string
  manifestPath: ManifestPath
  manifest: unknown
}): Analyzed => {
  const analyzed = analyzeManifest(input.manifest)
  if (input.manifestPath !== localManifestPath) {
    return analyzed
  }
  verifyToolchainVersions({
    nodeVersionFile: readRootFile(input.root, '.node-version').trim(),
    bunVersionFile: readRootFile(input.root, '.bun-version').trim(),
    packageJson: analyzed.manifest,
    ciWorkflow: readRootFile(input.root, '.github/workflows/ci.yml').trim(),
  })
  verifyNodeForgeReleaseBinding(analyzed.manifest)
  return analyzed
}

const assertMetadataUnchanged = (base: JsonObject, next: JsonObject): void => {
  const keys = [
    ...new Set([...Object.keys(base), ...Object.keys(next)]),
  ].toSorted()
  for (const key of keys) {
    if (!scopeSet.has(key) && !isDeepStrictEqual(base[key], next[key])) {
      throw new Error(`Metadata or policy field changed: ${key}`)
    }
  }
}

const changedDependency = (
  scope: Scope,
  name: string,
  from: unknown,
  to: unknown,
  decisions: readonly DependencyDecision[],
): DependencyChange | undefined => {
  if (from === to) {
    return undefined
  }
  const decision = decisions.find(
    (item) => item.line.scope === scope && item.line.name === name,
  )
  if (!decision || decision.reason !== undefined) {
    throw new Error(
      `Update of ${scope}.${name} is not allowed: ${decision?.reason ?? 'not a normal dependency'}`,
    )
  }
  if (typeof from !== 'string' || typeof to !== 'string') {
    throw new TypeError(`Dependency value changed type: ${scope}.${name}`)
  }
  if (!isAllowedNormalUpdate(from, to)) {
    throw new Error(
      `Update ${scope}.${name}: ${from} -> ${to} must be a stable same-major ^/~ update within range`,
    )
  }
  return { scope, name, from, to }
}

const validateScopeTransition = (
  scope: Scope,
  base: JsonObject,
  next: JsonObject,
  decisions: readonly DependencyDecision[],
): DependencyChange[] => {
  const baseSection = section(base, scope, 'HEAD ')
  const nextSection = section(next, scope, 'Working tree ')
  if ((baseSection === undefined) !== (nextSection === undefined)) {
    throw new Error(`Dependency section added or removed: ${scope}`)
  }
  if (!baseSection || !nextSection) {
    return []
  }
  const baseNames = new Set(Object.keys(baseSection))
  const nextNames = new Set(Object.keys(nextSection))
  const added = [...nextNames].find((name) => !baseNames.has(name))
  if (added !== undefined) {
    throw new Error(`Dependency addition is not allowed: ${scope}.${added}`)
  }
  const removed = [...baseNames].find((name) => !nextNames.has(name))
  if (removed !== undefined) {
    throw new Error(`Dependency removal is not allowed: ${scope}.${removed}`)
  }
  return [...baseNames].toSorted().flatMap((name) => {
    const change = changedDependency(
      scope,
      name,
      baseSection[name],
      nextSection[name],
      decisions,
    )
    return change ? [change] : []
  })
}

const validateGroupTransitions = (
  decisions: readonly DependencyDecision[],
  changes: readonly DependencyChange[],
): void => {
  const changed = new Set(changes.map(({ scope, name }) => `${scope}:${name}`))
  for (const [id, pattern] of synchronizedGroups) {
    const members = decisions.filter(({ line }) => pattern.test(line.name))
    const keys = new Set(
      members.map(({ line }) => `${line.scope}:${line.name}`),
    )
    if (![...keys].some((key) => changed.has(key))) {
      continue
    }
    if (members.some(({ reason }) => reason !== undefined)) {
      throw new Error(`${id} update is not allowed because the group is held`)
    }
    const missing = members
      .filter(({ line }) => !changed.has(`${line.scope}:${line.name}`))
      .map(({ line }) => `${line.scope}.${line.name}`)
      .toSorted()
    if (missing.length > 0) {
      throw new Error(
        `Partial ${id} group update rejected; missing changes for ${missing.join(', ')}`,
      )
    }
    const versions = new Set(
      changes
        .filter(({ scope, name }) => keys.has(`${scope}:${name}`))
        .map(({ to }) => parseNormalRange(to)?.version ?? ''),
    )
    if (versions.size !== 1) {
      throw new Error(`${id} group must update to one shared version`)
    }
  }
}

export const validateManifestTransition = (
  root: string,
  manifestPath: ManifestPath,
  baseText: string,
  nextText: string,
): DependencyChange[] => {
  const base = parseManifestObject(baseText, `${manifestPath} (HEAD)`)
  const next = parseManifestObject(nextText, manifestPath)
  const baseAnalyzed = validateManifestPolicy({
    root,
    manifestPath,
    manifest: base,
  })
  validateManifestPolicy({ root, manifestPath, manifest: next })
  assertMetadataUnchanged(base, next)
  const decisions = classifyManifest(baseAnalyzed)
  const changes = scopes.flatMap((scope) =>
    validateScopeTransition(scope, base, next, decisions),
  )
  validateGroupTransitions(decisions, changes)
  return changes
}

export const serializeManifest = (
  originalText: string,
  manifest: JsonObject,
): string => {
  const eol = originalText.includes('\r\n') ? '\r\n' : '\n'
  let serialized = JSON.stringify(
    manifest,
    null,
    /\n([ \t]+)"/.exec(originalText)?.[1] ?? '  ',
  )
  if (eol === '\r\n') {
    serialized = serialized.replaceAll('\n', '\r\n')
  }
  if (originalText.endsWith('\n')) {
    serialized += eol
  }
  return serialized
}

export const applyChangesToManifest = (
  manifest: JsonObject,
  changes: readonly DependencyChange[],
): JsonObject => {
  const next = structuredClone(manifest)
  for (const change of changes) {
    const value = section(next, change.scope)
    if (value === undefined) {
      throw new Error(`${change.scope} is not an object`)
    }
    value[change.name] = change.to
  }
  return next
}
