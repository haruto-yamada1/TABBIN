import { execFileSync, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

import {
  allowedManifestPaths,
  applyChangesToManifest,
  classifyManifest,
  isAllowedNormalUpdate,
  isRecord,
  legacyManifestPath,
  localManifestPath,
  parseManifestObject,
  parseNormalRange,
  protectedPaths,
  serializeManifest,
  synchronizedGroups,
  validateManifestPolicy,
  validateManifestTransition,
} from './local-dependency-policy'
import type {
  DependencyChange,
  DependencyDecision,
  DependencyLine,
  ManifestPath,
  ProtectedPath,
} from './local-dependency-policy'

const legacyArgs = [
  '--packageFile',
  legacyManifestPath,
  '--configFilePath',
  '.',
]
const ncuCliRelativePath = 'node_modules/npm-check-updates/build/cli.js'
const maxBuffer = 10 * 1024 * 1024
const maxDiagnosticLength = 4000
const childEnv = {
  ...process.env,
  NO_COLOR: '1',
  NO_UPDATE_NOTIFIER: '1',
}
const ncuBaseArgs =
  '--jsonUpgraded --target semver --pre 0 --configFileName .ncurc.json --configFilePath .'.split(
    ' ',
  )

export type CliCommand =
  | { command: 'check' | 'update'; manifestPath: ManifestPath }
  | { command: 'verify' }
  | { command: 'install' }

export const parseCliArguments = (argv: readonly string[]): CliCommand => {
  const [command, ...rest] = argv
  if (command === 'check' || command === 'update') {
    if (rest.length === 0) {
      return { command, manifestPath: localManifestPath }
    }
    const tokens = rest[0] === '--' ? rest.slice(1) : rest
    if (
      tokens.length === legacyArgs.length &&
      legacyArgs.every((token, index) => tokens[index] === token)
    ) {
      return { command, manifestPath: legacyManifestPath }
    }
    throw new Error(
      `${command} accepts no arguments for package.json, or only --packageFile ${legacyManifestPath} --configFilePath . (an optional leading -- is allowed)`,
    )
  }
  if (command === 'verify' || command === 'install') {
    if (rest.length !== 0) {
      throw new Error(`${command} does not accept arguments`)
    }
    return { command }
  }
  throw new Error(
    'Usage: local-dependency-update.ts check|update|verify|install',
  )
}

export const buildNcuFilter = (names: readonly string[]): string => {
  if (names.length === 0) {
    throw new Error('At least one eligible dependency is required for a filter')
  }
  const escaped = names
    .toSorted()
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`))
  return `/^(?:${escaped.join('|')})$/`
}

export const buildNcuArguments = (
  manifestPath: ManifestPath,
  filter: string,
): string[] => [
  ...ncuBaseArgs,
  '--packageFile',
  manifestPath,
  '--filter',
  filter,
]

export type CandidateQueryRequest = {
  manifestPath: ManifestPath
  eligibleNames: readonly string[]
  args: readonly string[]
}
export type CandidateQuery = (request: CandidateQueryRequest) => unknown

const asText = (value: unknown): string =>
  typeof value === 'string' ? value : ''
const readTextFile = (root: string, relativePath: string): string => {
  try {
    return readFileSync(path.join(root, relativePath), 'utf8')
  } catch {
    throw new Error(`Unable to read ${relativePath}`)
  }
}
const runGit = (root: string, args: readonly string[]): string =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
const currentHead = (root: string): string =>
  runGit(root, ['rev-parse', 'HEAD']).trim()
const readHeadFiles = (
  root: string,
  head: string,
): Map<ProtectedPath, string> => {
  const files = new Map<ProtectedPath, string>()
  for (const file of protectedPaths) {
    try {
      files.set(file, runGit(root, ['show', `${head}:${file}`]))
    } catch {
      throw new Error(`Unable to read ${file} from HEAD`)
    }
  }
  return files
}
const readCurrentManifests = (root: string): Map<ManifestPath, string> =>
  new Map(
    allowedManifestPaths.map((manifestPath) => [
      manifestPath,
      readTextFile(root, manifestPath),
    ]),
  )
const assertManifestsUnchanged = (
  root: string,
  texts: ReadonlyMap<ManifestPath, string>,
  context: string,
): void => {
  for (const manifestPath of allowedManifestPaths) {
    if (readTextFile(root, manifestPath) !== texts.get(manifestPath)) {
      throw new Error(
        `${manifestPath} changed ${context}; refusing to overwrite the changed bytes. Check git status before restoring manually.`,
      )
    }
  }
}
const validateManifestTexts = (
  root: string,
  headFiles: ReadonlyMap<ProtectedPath, string>,
  texts: ReadonlyMap<ManifestPath, string>,
): DependencyChange[] =>
  allowedManifestPaths.flatMap((manifestPath) => {
    const baseText = headFiles.get(manifestPath)
    const nextText = texts.get(manifestPath)
    if (baseText === undefined || nextText === undefined) {
      throw new Error(`Missing manifest snapshot for ${manifestPath}`)
    }
    return validateManifestTransition(root, manifestPath, baseText, nextText)
  })

const validateCandidates = (
  raw: unknown,
  decisions: readonly DependencyDecision[],
): Map<string, string> => {
  if (!isRecord(raw)) {
    throw new TypeError('ncu candidate JSON must be a JSON object')
  }
  const candidates = new Map<string, string>()
  for (const [name, value] of Object.entries(raw)) {
    if (typeof value !== 'string') {
      throw new TypeError(`Candidate version for ${name} must be a string`)
    }
    const matching = decisions.filter(({ line }) => line.name === name)
    if (
      matching.length === 0 ||
      matching.some(({ reason }) => reason !== undefined)
    ) {
      const reason = matching.find(({ reason }) => reason !== undefined)?.reason
      throw new Error(
        `Candidate returned for unknown or ineligible package: ${name}${reason === undefined ? '' : ` (${reason})`}`,
      )
    }
    for (const decision of matching) {
      if (!isAllowedNormalUpdate(decision.line.spec, value)) {
        throw new Error(
          `Rejected candidate ${name}: ${decision.line.spec} -> ${value} is not a stable same-major ^/~ update within range`,
        )
      }
    }
    candidates.set(name, value)
  }
  return candidates
}

const applyCandidateGroups = (
  decisions: readonly DependencyDecision[],
  inputCandidates: ReadonlyMap<string, string>,
): {
  candidates: Map<string, string>
  heldReasons: Map<string, string>
} => {
  const candidates = new Map(inputCandidates)
  const heldReasons = new Map<string, string>()
  for (const [id, pattern] of synchronizedGroups) {
    const members = decisions.filter(({ line }) => pattern.test(line.name))
    if (members.some(({ reason }) => reason !== undefined)) {
      continue
    }
    const names = [...new Set(members.map(({ line }) => line.name))].toSorted()
    if (!names.some((name) => candidates.has(name))) {
      continue
    }
    const missing = names.filter((name) => !candidates.has(name))
    let reason: string | undefined
    if (missing.length > 0) {
      reason = `group-partial-candidate (${id}): missing candidates for ${missing.join(', ')}`
    } else {
      const versions = new Set(
        names.map(
          (name) => parseNormalRange(candidates.get(name) ?? '')?.version ?? '',
        ),
      )
      if (versions.size !== 1) {
        reason = `group-candidate-mismatch (${id}): candidates use ${[...versions].toSorted().join(', ')}`
      }
    }
    if (reason === undefined) {
      continue
    }
    for (const name of names) {
      candidates.delete(name)
    }
    for (const member of members) {
      heldReasons.set(`${member.line.scope}:${member.line.name}`, reason)
    }
  }
  return { candidates, heldReasons }
}

export type UpdatePlan = {
  root: string
  manifestPath: ManifestPath
  originalText: string
  nextText: string
  changed: boolean
  updates: DependencyChange[]
  skipped: (DependencyLine & { reason: string })[]
}

export const buildUpdatePlan = (input: {
  root: string
  manifestPath: ManifestPath
  queryCandidates: CandidateQuery
}): UpdatePlan => {
  const { root, manifestPath } = input
  const headFiles = readHeadFiles(root, currentHead(root))
  const initialTexts = readCurrentManifests(root)
  validateManifestTexts(root, headFiles, initialTexts)
  const originalText = initialTexts.get(manifestPath)
  if (originalText === undefined) {
    throw new Error(`Unable to read ${manifestPath}`)
  }
  const manifest = parseManifestObject(originalText, manifestPath)
  const decisions = classifyManifest(
    validateManifestPolicy({ root, manifestPath, manifest }),
  )
  const eligibleNames = [
    ...new Set(
      decisions
        .filter(({ reason }) => reason === undefined)
        .map(({ line }) => line.name),
    ),
  ].toSorted()
  let raw: unknown = {}
  if (eligibleNames.length > 0) {
    raw = input.queryCandidates({
      manifestPath,
      eligibleNames,
      args: buildNcuArguments(manifestPath, buildNcuFilter(eligibleNames)),
    })
  }
  assertManifestsUnchanged(
    root,
    initialTexts,
    'while preparing the update plan',
  )
  const grouped = applyCandidateGroups(
    decisions,
    validateCandidates(raw, decisions),
  )
  const updates: DependencyChange[] = []
  const skipped: (DependencyLine & { reason: string })[] = []
  for (const { line, reason: policyReason } of decisions) {
    const reason =
      policyReason ?? grouped.heldReasons.get(`${line.scope}:${line.name}`)
    if (reason !== undefined) {
      skipped.push({ ...line, reason })
      continue
    }
    const to = grouped.candidates.get(line.name)
    if (to !== undefined) {
      updates.push({
        scope: line.scope,
        name: line.name,
        from: line.spec,
        to,
      })
    }
  }
  const nextText =
    updates.length === 0
      ? originalText
      : serializeManifest(
          originalText,
          applyChangesToManifest(manifest, updates),
        )
  const finalTexts = new Map(initialTexts)
  finalTexts.set(manifestPath, nextText)
  validateManifestTexts(root, headFiles, finalTexts)
  return {
    root,
    manifestPath,
    originalText,
    nextText,
    changed: updates.length > 0,
    updates,
    skipped,
  }
}

export const writeFileAtomically = (
  filePath: string,
  content: string,
  expectedCurrent?: string,
): void => {
  const assertCurrent = (): void => {
    if (
      expectedCurrent !== undefined &&
      readFileSync(filePath, 'utf8') !== expectedCurrent
    ) {
      throw new Error(
        `${filePath} changed while preparing update; refusing to overwrite`,
      )
    }
  }
  assertCurrent()
  const tempPath = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${randomUUID()}.tmp`,
  )
  try {
    writeFileSync(tempPath, content, 'utf8')
    assertCurrent()
    renameSync(tempPath, filePath)
  } catch (error) {
    try {
      unlinkSync(tempPath)
    } catch {
      // The temporary file was already moved or never created.
    }
    throw error
  }
}

export const applyUpdatePlan = (plan: UpdatePlan): void => {
  if (plan.changed) {
    writeFileAtomically(
      path.join(plan.root, plan.manifestPath),
      plan.nextText,
      plan.originalText,
    )
  }
}

export const verifyManifestUpdates = (input: {
  root: string
}): DependencyChange[] => {
  const headFiles = readHeadFiles(input.root, currentHead(input.root))
  return validateManifestTexts(
    input.root,
    headFiles,
    readCurrentManifests(input.root),
  )
}

export type CommandResult = {
  status: number | null
  stdout: string
  stderr: string
  error: string | undefined
}
export type InstallRunner = (root: string) => CommandResult

export const runLocalBunInstall: InstallRunner = (root) => {
  const result = spawnSync(process.execPath, ['install'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer,
    env: childEnv,
  })
  return {
    status: result.status,
    stdout: asText(result.stdout),
    stderr: asText(result.stderr),
    error: result.error ? result.error.message : undefined,
  }
}

const sensitivePatterns: readonly [RegExp, string][] = [
  [/https?:\/\/[^\s/@]+(?::[^\s/@]*)?@/gi, 'https://[redacted]@'],
  [/\bBearer\s+\S+/gi, 'Bearer [redacted]'],
  [
    /\bAuthorization\b[ \t]*[:=][ \t]*Basic[ \t]+\S+/gi,
    'Authorization=[redacted]',
  ],
  [
    /\b(_authToken|NPM_TOKEN|NODE_AUTH_TOKEN|TOKEN|PASSWORD|SECRET|AUTHORIZATION)\b\s*[=:]\s*\S+/gi,
    '$1=[redacted]',
  ],
  [/\bnpm_[A-Za-z0-9]{16,}\b/g, '[redacted-npm-token]'],
  [/\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g, '[redacted-token]'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[redacted-token]'],
]

export const sanitizeLogText = (text: string): string => {
  let sanitized = text
  for (const [pattern, replacement] of sensitivePatterns) {
    sanitized = sanitized.replace(pattern, replacement)
  }
  return sanitized.slice(0, maxDiagnosticLength)
}

const waitPattern =
  /minimum[\s_-]*release[\s_-]*age|release[\s_-]*age|published[^\n]*(?:too\s+recent|less\s+than|only\s+\d+\s*(?:day|hour)|\b\d+\s+(?:day|hour)s?\s+ago)|(?:package|version)[^\n]*(?:too\s+new|too\s+recent)|younger\s+than[^\n]*(?:release|age|days?|hours?)|cooldown|(?:need\s+to|please)\s+wait[^\n]*(?:day|hour|release|age)/i

export const classifyInstallDiagnostic = (stderr: string): 'wait' | 'general' =>
  waitPattern.test(stderr) ? 'wait' : 'general'

type InstallCategory = 'wait' | 'peer' | 'general'

const failureGuidance = (category: InstallCategory): string => {
  if (category === 'wait') {
    return 'bun install は7日待機（minimumReleaseAge）により失敗しました。待機設定や除外設定を変更せず、早期に再実行しないでください。公開から7日経過後に再実行してください。'
  }
  if (category === 'peer') {
    return (
      'bun install は peer dependency 警告を出力しました。成功扱いにせず、manifest・lockfile を開始前へ復元しました。' +
      'peer 警告を確認し、待機設定を変更せずに原因を解消してください。'
    )
  }
  return (
    'bun install が失敗しました。待機関連のエラーとは断定できないため一般的な失敗として扱います。' +
    '公開時刻が新しく7日待機の可能性が残る場合は、対象版の公開日時を確認し、7日経過まで再実行しないでください。' +
    '待機設定や除外設定は変更しないでください。'
  )
}

const formatFailureMessage = (
  category: InstallCategory,
  detail: string,
  emptyOutput: boolean,
): string =>
  `${failureGuidance(category)}\n${
    emptyOutput
      ? 'bun install は終了コード0でしたが出力が空のため、成功を確認できません。\n'
      : ''
  }${detail}`.trimEnd()

type RepoState = { head: string; index: string; staged: string }

const captureRepoState = (root: string): RepoState => ({
  head: currentHead(root),
  index: runGit(root, ['ls-files', '-s', '--', ...protectedPaths]),
  staged: runGit(root, [
    'diff',
    '--cached',
    '--name-only',
    '--',
    ...protectedPaths,
  ]).trim(),
})

const assertRepoStateUnchanged = (root: string, initial: RepoState): void => {
  const current = captureRepoState(root)
  if (
    current.head !== initial.head ||
    current.index !== initial.index ||
    current.staged !== initial.staged ||
    current.staged !== ''
  ) {
    throw new Error(
      `Git HEAD or index changed for the protected paths; refusing to overwrite external changes. Manual restore: git restore -- ${protectedPaths.join(' ')}`,
    )
  }
}

const restoreHeadFiles = (
  root: string,
  headFiles: ReadonlyMap<ProtectedPath, string>,
): void => {
  try {
    for (const file of protectedPaths) {
      const content = headFiles.get(file)
      if (content === undefined) {
        throw new Error(`Missing base snapshot for ${file}`)
      }
      writeFileAtomically(path.join(root, file), content)
    }
  } catch {
    throw new Error(
      `Failed to restore package.json, tools/legacy-tooling/package.json and bun.lock. Restore manually with: git restore -- ${protectedPaths.join(' ')}`,
    )
  }
}

export type InstallOutcome =
  | { status: 'skipped'; reason: 'no-manifest-changes' }
  | { status: 'installed'; warnings: string }
  | {
      status: 'failed'
      category: InstallCategory
      restored: boolean
      message: string
      stderr: string
      stdout: string
    }

const classifyInstallOutcome = (
  result: CommandResult,
  rawDetail: string,
): {
  succeeded: boolean
  category: InstallCategory
  emptySuccess: boolean
} => {
  const peerWarning = /peer\s+dependenc/i.test(rawDetail)
  const emptySuccess =
    result.status === 0 && result.error === undefined && rawDetail === ''
  if (
    result.status === 0 &&
    result.error === undefined &&
    !peerWarning &&
    !emptySuccess
  ) {
    return { succeeded: true, category: 'general', emptySuccess }
  }
  let category: InstallCategory = 'general'
  if (peerWarning) {
    category = 'peer'
  } else if (classifyInstallDiagnostic(rawDetail) === 'wait') {
    category = 'wait'
  }
  return { succeeded: false, category, emptySuccess }
}

export const installDependencies = (input: {
  root: string
  runner?: InstallRunner
}): InstallOutcome => {
  const { root } = input
  const runner = input.runner ?? runLocalBunInstall
  const initial = captureRepoState(root)
  if (initial.staged !== '') {
    throw new Error(
      `Staged changes are not allowed before install: ${initial.staged}`,
    )
  }
  const headFiles = readHeadFiles(root, initial.head)
  if (headFiles.get('bun.lock') !== readTextFile(root, 'bun.lock')) {
    throw new Error('bun.lock must match HEAD before install')
  }
  const initialTexts = readCurrentManifests(root)
  const changes = validateManifestTexts(root, headFiles, initialTexts)
  if (changes.length === 0) {
    return { status: 'skipped', reason: 'no-manifest-changes' }
  }
  assertRepoStateUnchanged(root, initial)
  const result = runner(root)
  assertRepoStateUnchanged(root, initial)
  assertManifestsUnchanged(root, initialTexts, 'during bun install')
  const rawDetail = [result.stderr, result.stdout, result.error ?? '']
    .filter((text) => text.trim() !== '')
    .join('\n')
    .trim()
  const outcome = classifyInstallOutcome(result, rawDetail)
  const stderr = sanitizeLogText(result.stderr)
  const stdout = sanitizeLogText(result.stdout)
  if (outcome.succeeded) {
    return { status: 'installed', warnings: stderr }
  }
  const message = formatFailureMessage(
    outcome.category,
    sanitizeLogText(rawDetail),
    outcome.emptySuccess,
  )
  restoreHeadFiles(root, headFiles)
  return {
    status: 'failed',
    category: outcome.category,
    restored: true,
    message,
    stderr,
    stdout,
  }
}

export const queryNcuCandidates = (
  root: string,
  request: CandidateQueryRequest,
): unknown => {
  const cliPath = path.join(root, ncuCliRelativePath)
  if (!existsSync(cliPath)) {
    throw new Error(
      'Local npm-check-updates CLI is not installed; prepare a frozen install first',
    )
  }
  const result = spawnSync('node', [cliPath, ...request.args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer,
    env: childEnv,
  })
  if (result.error) {
    throw new Error(
      `Failed to start local npm-check-updates with project Node: ${sanitizeLogText(result.error.message)}`,
    )
  }
  if (result.status !== 0) {
    const detail = sanitizeLogText(
      [asText(result.stderr), asText(result.stdout)]
        .filter((text) => text.trim() !== '')
        .join('\n')
        .trim(),
    )
    throw new Error(
      `Local npm-check-updates failed with status ${String(result.status)}${detail === '' ? '' : `\n${detail}`}`,
    )
  }
  const stderr = asText(result.stderr).trim()
  if (stderr !== '') {
    process.stderr.write(`${sanitizeLogText(stderr)}\n`)
  }
  const stdout = asText(result.stdout).trim()
  if (stdout === '') {
    throw new Error('Local npm-check-updates returned empty output')
  }
  try {
    const parsed: unknown = JSON.parse(stdout)
    return parsed
  } catch {
    throw new TypeError('Local npm-check-updates returned invalid JSON')
  }
}

const runMain = (argv: readonly string[]): number => {
  try {
    const command = parseCliArguments(argv)
    const root = process.cwd()
    if (command.command === 'verify') {
      console.log(
        JSON.stringify(
          { command: 'verify', changes: verifyManifestUpdates({ root }) },
          null,
          2,
        ),
      )
      return 0
    }
    if (command.command === 'install') {
      const outcome = installDependencies({ root })
      if (outcome.status === 'failed') {
        console.error(outcome.message)
        return 1
      }
      console.log(JSON.stringify({ command: 'install', ...outcome }, null, 2))
      return 0
    }
    const plan = buildUpdatePlan({
      root,
      manifestPath: command.manifestPath,
      queryCandidates: (request) => queryNcuCandidates(root, request),
    })
    if (command.command === 'update') {
      applyUpdatePlan(plan)
    }
    console.log(
      JSON.stringify(
        {
          command: command.command,
          manifest: plan.manifestPath,
          candidates: plan.updates,
          skipped: plan.skipped,
        },
        null,
        2,
      ),
    )
    return 0
  } catch (error) {
    console.error(
      sanitizeLogText(error instanceof Error ? error.message : String(error)),
    )
    return 1
  }
}

if (import.meta.main) {
  process.exitCode = runMain(process.argv.slice(2))
}
