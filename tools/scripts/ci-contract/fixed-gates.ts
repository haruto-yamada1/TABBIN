import { parse } from 'yaml'

import {
  validatePerformanceBaseline,
  validatePerformanceSources,
} from './performance-contract.ts'
import {
  validateRequiredWorkflow,
  validateWorkflowTriggers,
} from './required-workflow.ts'
import { diagnostic, isRecord, requireRecord } from './types.ts'
import type { Diagnostic } from './types.ts'

const workflowPath = '.github/workflows/ci.yml'

export const playwrightConfigs = [
  'playwright.config.ts',
  'playwright.academy.config.ts',
  'playwright.budget.config.ts',
  'playwright.firefox.config.ts',
  'playwright.indexeddb.config.ts',
  'playwright.loads.config.ts',
  'playwright.release.config.ts',
  'playwright.rendering.config.ts',
  'playwright.visual.config.ts',
] as const

export const gateFiles = [
  'package.json',
  workflowPath,
  'knip.json',
  '.dependency-cruiser.cjs',
  '.storybook/main.ts',
  'docs/testing/performance-budget-baseline.json',
  'tools/performance-budget/report.ts',
  ...playwrightConfigs,
] as const

const testScripts = [
  'test',
  'test:coverage',
  'test:node',
  'test:dom',
  'test:changed',
  'test:related',
]

const requiredJobs = [
  'lint-typecheck',
  'build-artifacts',
  'verify-build',
  'run-tests',
  'coverage',
  'indexeddb-browser-semantics',
  'e2e-accessibility',
  'firefox-extension-smoke',
  'firefox-native-release',
  'performance-budget',
  'storybook-visual',
  'flake-diagnostics',
]

const readText = (files: ReadonlyMap<string, string>, file: string): string => {
  const content = files.get(file)
  if (content === undefined) {
    throw new Error(`Missing configuration: ${file}`)
  }
  return content
}

const readJson = (
  files: ReadonlyMap<string, string>,
  file: string,
): Record<string, unknown> => {
  const value: unknown = JSON.parse(readText(files, file))
  return requireRecord(value, file)
}

const contains = (value: unknown, text: string): boolean =>
  typeof value === 'string' && value.includes(text)

const hasEntry = (value: unknown, entry: string): boolean =>
  Array.isArray(value) && value.includes(entry)

const verifyScript = (valid: boolean, name: string): Diagnostic[] =>
  valid ? [] : [diagnostic('gate-script', 'package.json', name)]

const verifyScripts = (files: ReadonlyMap<string, string>): Diagnostic[] => {
  const scripts = requireRecord(
    readJson(files, 'package.json').scripts,
    'scripts',
  )
  return [
    ...testScripts.flatMap((name) =>
      verifyScript(contains(scripts[name], 'vitest.ci.config.ts'), name),
    ),
    ...['ci:test', 'ci:lint', 'arch:check'].flatMap((name) =>
      verifyScript(typeof scripts[name] === 'string', name),
    ),
    ...verifyScript(
      scripts['perf:budget'] ===
        'playwright test --config playwright.budget.config.ts --repeat-each=3',
      'perf:budget',
    ),
    ...verifyScript(
      contains(scripts['quality:check'], 'verify:storage-writer-inventory'),
      'quality:check / storage writer',
    ),
    ...verifyScript(
      contains(scripts['quality:check'], 'arch:check'),
      'quality:check / architecture',
    ),
    ...verifyScript(
      scripts['verify:vitest-ci-contract'] ===
        'node tools/scripts/verify-vitest-ci-contract.ts',
      'verify:vitest-ci-contract',
    ),
    ...verifyScript(
      contains(scripts['quality:check'], 'verify:vitest-ci-contract'),
      'quality:check / independent contract',
    ),
  ]
}

const isIndependentStep = (step: unknown): boolean =>
  isRecord(step) &&
  step.run === 'bun run verify:vitest-ci-contract' &&
  step.if === undefined &&
  step['continue-on-error'] === undefined

const verifyWorkflow = (files: ReadonlyMap<string, string>): Diagnostic[] => {
  const value: unknown = parse(readText(files, workflowPath))
  const workflow = requireRecord(value, workflowPath)
  const jobs = requireRecord(workflow.jobs, 'jobs')
  const lint = jobs['lint-typecheck']
  const steps = isRecord(lint) ? lint.steps : undefined
  const independent = Array.isArray(steps) && steps.some(isIndependentStep)
  return [
    ...validateWorkflowTriggers(workflow),
    ...validateRequiredWorkflow(jobs),
    ...requiredJobs
      .filter((name) => !isRecord(jobs[name]))
      .map((name) => diagnostic('gate-job', workflowPath, name)),
    ...(independent
      ? []
      : [
          diagnostic(
            'gate-independent-step',
            workflowPath,
            'Missing unconditional independent contract step',
          ),
        ]),
  ]
}

const verifyArchitecture = (
  files: ReadonlyMap<string, string>,
): Diagnostic[] => {
  const workspaces = requireRecord(
    readJson(files, 'knip.json').workspaces,
    'workspaces',
  )
  const root = requireRecord(workspaces['.'], 'Knip root workspace')
  const cruiser = readText(files, '.dependency-cruiser.cjs')
  const knipValid =
    hasEntry(root.project, 'src/contexts/**/*.{ts,tsx}') &&
    hasEntry(root.entry, 'src/contexts/**/*.{test,stories}.{ts,tsx}')
  const cruiserValid =
    cruiser.includes('src/contexts/[^/]+/') &&
    !cruiser.includes('src/contexts/saved-tabs/')
  return [
    ...(knipValid
      ? []
      : [diagnostic('gate-knip', 'knip.json', 'Context glob missing')]),
    ...(cruiserValid
      ? []
      : [
          diagnostic(
            'gate-architecture',
            '.dependency-cruiser.cjs',
            'Context-generic architecture glob missing',
          ),
        ]),
  ]
}

type Scan = { readonly text: string; readonly next: number }

const scanLineComment = (source: string, start: number): Scan => {
  let i = start
  while (i < source.length && source.charAt(i) !== '\n') {
    i += 1
  }
  return { text: ' '.repeat(i - start), next: i }
}

const scanBlockComment = (source: string, start: number): Scan => {
  let i = start + 2
  let text = '  '
  while (
    i < source.length &&
    !(source.charAt(i) === '*' && source.charAt(i + 1) === '/')
  ) {
    text += source.charAt(i) === '\n' ? '\n' : ' '
    i += 1
  }
  return { text: `${text}  `, next: Math.min(i + 2, source.length) }
}

/** 文字列リテラルを保持しつつ行・ブロックコメントを空白へ置換する。 */
export const stripComments = (source: string): string => {
  let result = ''
  let quote: string | null = null
  for (let i = 0; i < source.length; i += 1) {
    const char = source.charAt(i)
    const next = source.charAt(i + 1)
    if (quote !== null) {
      result += char
      if (char === '\\') {
        result += next
        i += 1
      } else if (char === quote) {
        quote = null
      }
      continue
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char
      result += char
      continue
    }
    if (char === '/' && next === '/') {
      const scan = scanLineComment(source, i)
      result += scan.text
      i = scan.next - 1
      continue
    }
    if (char === '/' && next === '*') {
      const scan = scanBlockComment(source, i)
      result += scan.text
      i = scan.next - 1
      continue
    }
    result += char
  }
  return result
}

const stringLiterals = (segment: string): string[] =>
  [...segment.matchAll(/'([^']*)'|"([^"]*)"/g)].map(
    (match) => match[1] ?? match[2] ?? '',
  )

/** コメント除外後の有効な `stories` 配列に登録された glob を返す。 */
export const storybookStories = (source: string): string[] => {
  const uncommented = stripComments(source)
  const key = /stories\s*:/.exec(uncommented)
  if (key === null) {
    return []
  }
  const open = uncommented.indexOf('[', key.index)
  if (open === -1) {
    return []
  }
  let depth = 0
  let quote: string | null = null
  for (let i = open; i < uncommented.length; i += 1) {
    const char = uncommented.charAt(i)
    if (quote !== null) {
      if (char === '\\') {
        i += 1
      } else if (char === quote) {
        quote = null
      }
      continue
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char
    } else if (char === '[') {
      depth += 1
    } else if (char === ']') {
      depth -= 1
      if (depth === 0) {
        return stringLiterals(uncommented.slice(open, i + 1))
      }
    }
  }
  return []
}

/** 対応する閉じ括弧までの部分文字列を返す（文字列内は無視する）。 */
const balancedSlice = (
  source: string,
  openIndex: number,
  open: string,
  close: string,
): string | null => {
  let depth = 0
  let quote: string | null = null
  for (let i = openIndex; i < source.length; i += 1) {
    const char = source.charAt(i)
    if (quote !== null) {
      if (char === '\\') {
        i += 1
      } else if (char === quote) {
        quote = null
      }
      continue
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char
    } else if (char === open) {
      depth += 1
    } else if (char === close) {
      depth -= 1
      if (depth === 0) {
        return source.slice(openIndex, i + 1)
      }
    }
  }
  return null
}

/** 最上位のカンマで分割する（括弧・文字列の内側は分割しない）。 */
const splitTopLevel = (text: string): string[] => {
  const parts: string[] = []
  let depth = 0
  let quote: string | null = null
  let start = 0
  for (let i = 0; i < text.length; i += 1) {
    const char = text.charAt(i)
    if (quote !== null) {
      if (char === '\\') {
        i += 1
      } else if (char === quote) {
        quote = null
      }
      continue
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char
    } else if ('([{'.includes(char)) {
      depth += 1
    } else if (')]}'.includes(char)) {
      depth -= 1
    } else if (char === ',' && depth === 0) {
      parts.push(text.slice(start, i))
      start = i + 1
    }
  }
  parts.push(text.slice(start))
  return parts.map((part) => part.trim()).filter((part) => part.length > 0)
}

type ObjectEntry =
  | { readonly kind: 'spread'; readonly expression: string }
  | { readonly kind: 'value'; readonly key: string; readonly value: string }

const objectEntries = (objectText: string): ObjectEntry[] => {
  const inner = objectText.slice(1, -1)
  return splitTopLevel(inner).map((part) => {
    if (part.startsWith('...')) {
      return { kind: 'spread', expression: part.slice(3).trim() }
    }
    const colon = part.indexOf(':')
    if (colon === -1) {
      return { kind: 'value', key: part.trim(), value: '' }
    }
    return {
      kind: 'value',
      key: part
        .slice(0, colon)
        .trim()
        .replace(/^['"]|['"]$/g, ''),
      value: part.slice(colon + 1).trim(),
    }
  })
}

/** トップレベルの `const name = { ... }` を集める。 */
const constObjects = (source: string): ReadonlyMap<string, string> => {
  const consts = new Map<string, string>()
  const pattern =
    /(?:^|\n)\s*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*\{/g
  for (const match of source.matchAll(pattern)) {
    const open = source.indexOf('{', match.index)
    const object = open === -1 ? null : balancedSlice(source, open, '{', '}')
    if (object !== null && match[1] !== undefined) {
      consts.set(match[1], object)
    }
  }
  return consts
}

/**
 * オブジェクトリテラルを、spread を出現順に展開し後勝ちで上書きした
 * key → 未評価の値テキスト の対応へ解決する。識別子でない spread や
 * 未定義の spread は解決できない構造として null を返す（fail-closed）。
 */
const resolveObject = (
  objectText: string,
  consts: ReadonlyMap<string, string>,
  depth = 0,
): ReadonlyMap<string, string> | null => {
  if (depth > 5) {
    return null
  }
  const resolved = new Map<string, string>()
  for (const entry of objectEntries(objectText)) {
    if (entry.kind === 'spread') {
      if (!/^[A-Za-z_$][\w$]*$/.test(entry.expression)) {
        return null
      }
      const target = consts.get(entry.expression)
      if (target === undefined) {
        return null
      }
      const spread = resolveObject(target, consts, depth + 1)
      if (spread === null) {
        return null
      }
      for (const [key, value] of spread) {
        resolved.set(key, value)
      }
      continue
    }
    resolved.set(entry.key, entry.value)
  }
  return resolved
}

/**
 * `export default` に実際に渡されるオブジェクトを解決する。
 * ファイル先頭の文字列ではなく export された設定値が照合対象。
 * 解決できない構造は null（呼び出し側で拒否する）。
 */
const exportedConfig = (source: string): ReadonlyMap<string, string> | null => {
  const uncommented = stripComments(source)
  const consts = constObjects(uncommented)
  const marker = /export\s+default\s+/.exec(uncommented)
  if (marker === null) {
    return null
  }
  const rest = uncommented.slice(marker.index + marker[0].length)
  if (rest.startsWith('{')) {
    const object = balancedSlice(rest, 0, '{', '}')
    return object === null ? null : resolveObject(object, consts)
  }
  const call = /^defineConfig\s*\(/.exec(rest)
  if (call !== null) {
    const parens = balancedSlice(rest, call[0].length - 1, '(', ')')
    if (parens === null) {
      return null
    }
    const argument = parens.slice(1, -1).trim()
    if (argument.startsWith('{')) {
      const object = balancedSlice(argument, 0, '{', '}')
      return object === null ? null : resolveObject(object, consts)
    }
    if (/^[A-Za-z_$][\w$]*$/.test(argument)) {
      const target = consts.get(argument)
      return target === undefined ? null : resolveObject(target, consts)
    }
    return null
  }
  if (/^[A-Za-z_$][\w$]*$/.test(rest.trim().split(/[\s;]/)[0] ?? '')) {
    const target = consts.get(rest.trim().split(/[\s;]/)[0] ?? '')
    return target === undefined ? null : resolveObject(target, consts)
  }
  return null
}

const rawString = (raw: string | undefined): string | undefined => {
  if (raw === undefined) {
    return undefined
  }
  const match = /^'([^']*)'$|^"([^"]*)"$/.exec(raw.trim())
  return match === null ? undefined : (match[1] ?? match[2])
}

const rawStringList = (raw: string | undefined): string[] => {
  if (raw === undefined) {
    return []
  }
  const trimmed = raw.trim()
  if (trimmed.startsWith('[')) {
    return stringLiterals(trimmed)
  }
  const single = rawString(trimmed)
  return single === undefined ? [] : [single]
}

const configValue = (
  config: ReadonlyMap<string, string> | null,
  key: string,
): string | undefined =>
  config === null ? undefined : rawString(config.get(key))

const configList = (
  config: ReadonlyMap<string, string> | null,
  key: string,
): string[] => (config === null ? [] : rawStringList(config.get(key)))

/** projects 配列内の各オブジェクトも export 値として解決する。 */
const projectConfigs = (
  config: ReadonlyMap<string, string> | null,
  source: string,
): readonly (ReadonlyMap<string, string> | null)[] => {
  if (config === null) {
    return []
  }
  const raw = config.get('projects')
  if (raw === undefined || !raw.trim().startsWith('[')) {
    return []
  }
  const consts = constObjects(stripComments(source))
  return splitTopLevel(raw.slice(1, -1)).map((element) =>
    element.startsWith('{') ? resolveObject(element, consts) : null,
  )
}

/** glob を正規表現へ変換する（star-star、star、疑問符のみ対応）。 */
const globMatches = (glob: string, target: string): boolean => {
  let pattern = ''
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob.charAt(i)
    if (char === '*' && glob.charAt(i + 1) === '*') {
      if (glob.charAt(i + 2) === '/') {
        pattern += '(?:.*/)?'
        i += 2
      } else {
        pattern += '.*'
        i += 1
      }
    } else if (char === '*') {
      pattern += '[^/]*'
    } else if (char === '?') {
      pattern += '[^/]'
    } else {
      pattern += [
        '.',
        '+',
        '^',
        '$',
        '{',
        '}',
        '(',
        ')',
        '|',
        '[',
        ']',
        '\\',
      ].includes(char)
        ? `\\${char}`
        : char
    }
  }
  return new RegExp(`^${pattern}$`).test(target)
}

/** testIgnore の値（glob 文字列・配列・正規表現）が対象を除外するか。 */
const ignoreExcludes = (raw: string | undefined, target: string): boolean => {
  if (raw === undefined) {
    return false
  }
  const trimmed = raw.trim()
  const candidates = [target, target.replace(/^e2e\//, '')]
  if (trimmed.startsWith('/') && trimmed.lastIndexOf('/') > 0) {
    const regex = new RegExp(trimmed.slice(1, trimmed.lastIndexOf('/')))
    return candidates.some((candidate) => regex.test(candidate))
  }
  return rawStringList(trimmed).some((glob) =>
    candidates.some((candidate) => globMatches(glob, candidate)),
  )
}

export const academyTargets = [
  'e2e/academy-domain-practice.extension.spec.ts',
  'e2e/academy-fixtures.extension.spec.ts',
  'e2e/academy-practice.extension.spec.ts',
  'e2e/academy-progress.extension.spec.ts',
  'e2e/academy-quality.extension.spec.ts',
  'e2e/academy-screen-guide.extension.spec.ts',
  'e2e/academy-ui.extension.spec.ts',
  'e2e/academy-videos.extension.spec.ts',
] as const

export const releaseTargets = [
  'e2e/release.extension.spec.ts',
  'e2e/options.extension.spec.ts',
  'e2e/expired-tabs-alarm-lifecycle.extension.spec.ts',
] as const

const releasePatterns = [
  '**/release.extension.spec.ts',
  '**/options.extension.spec.ts',
  '**/expired-tabs-alarm-lifecycle.extension.spec.ts',
] as const

/** testIgnore 群のいずれかで除外される必須対象を診断として返す。 */
const excludedByIgnore = (
  code: string,
  file: string,
  targets: readonly string[],
  ignores: readonly (string | undefined)[],
): Diagnostic[] =>
  targets
    .filter((target) => ignores.some((raw) => ignoreExcludes(raw, target)))
    .map((target) =>
      diagnostic(
        code,
        file,
        `Required target excluded by testIgnore: ${target}`,
      ),
    )

const verifyPlaywrightMigration = (
  files: ReadonlyMap<string, string>,
  inventory: readonly string[],
): Diagnostic[] => {
  const issues: Diagnostic[] = []
  const academyFile = 'playwright.academy.config.ts'
  const academy = readText(files, academyFile)
  const academyConfig = exportedConfig(academy)
  if (
    configValue(academyConfig, 'testDir') !== './e2e' ||
    configValue(academyConfig, 'testMatch') !== '**/academy-*.extension.spec.ts'
  ) {
    issues.push(
      diagnostic(
        'gate-playwright-academy',
        academyFile,
        'Academy target changed',
      ),
    )
  }
  // testIgnore で必須対象が除外される設定も対象変更として拒否する。
  issues.push(
    ...excludedByIgnore(
      'gate-playwright-academy',
      academyFile,
      academyTargets,
      [academyConfig?.get('testIgnore')],
    ),
  )
  const releaseFile = 'playwright.release.config.ts'
  const release = readText(files, releaseFile)
  const releaseConfig = exportedConfig(release)
  const releaseProjects = projectConfigs(releaseConfig, release)
  const patterns = [
    ...configList(releaseConfig, 'testMatch'),
    ...releaseProjects.flatMap((project) => configList(project, 'testMatch')),
  ]
  if (
    configValue(releaseConfig, 'testDir') !== './e2e' ||
    patterns.length !== releasePatterns.length ||
    !releasePatterns.every((pattern) => patterns.includes(pattern))
  ) {
    issues.push(
      diagnostic(
        'gate-playwright-release',
        releaseFile,
        'Release target changed',
      ),
    )
  }
  const releaseIgnores = [
    releaseConfig?.get('testIgnore'),
    ...releaseProjects.map((project) => project?.get('testIgnore')),
  ]
  issues.push(
    ...excludedByIgnore(
      'gate-playwright-release',
      releaseFile,
      releaseTargets,
      releaseIgnores,
    ),
  )
  if (inventory.length > 0) {
    const present = new Set(inventory)
    for (const target of academyTargets) {
      if (!present.has(target)) {
        issues.push(
          diagnostic(
            'gate-playwright-academy',
            academyFile,
            `Missing Academy target: ${target}`,
          ),
        )
      }
    }
    for (const target of releaseTargets) {
      if (!present.has(target)) {
        issues.push(
          diagnostic(
            'gate-playwright-release',
            releaseFile,
            `Missing release target: ${target}`,
          ),
        )
      }
    }
  }
  return issues
}

const verifyPerformance = (
  files: ReadonlyMap<string, string>,
): Diagnostic[] => {
  const file = 'docs/testing/performance-budget-baseline.json'
  const baseline = readJson(files, file)
  return [
    ...validatePerformanceBaseline(baseline),
    ...validatePerformanceSources(
      readText(files, 'tools/performance-budget/report.ts'),
      readText(files, 'playwright.budget.config.ts'),
    ),
  ]
}

/** 既存の固定パス契約を独立して実行する。意味の強化は #1214/#1215。 */
export const validateFixedGates = (
  files: ReadonlyMap<string, string>,
  inventory: readonly string[] = [],
): Diagnostic[] => [
  ...verifyScripts(files),
  ...verifyWorkflow(files),
  ...verifyArchitecture(files),
  ...(storybookStories(readText(files, '.storybook/main.ts')).includes(
    '../src/contexts/**/*.stories.@(js|jsx|mjs|ts|tsx)',
  )
    ? []
    : [
        diagnostic(
          'gate-storybook',
          '.storybook/main.ts',
          'Context story glob missing from stories',
        ),
      ]),
  ...playwrightConfigs
    .filter((file) => !readText(files, file).includes("testDir: './e2e"))
    .map((file) =>
      diagnostic('gate-playwright', file, 'Missing e2e test root'),
    ),
  ...verifyPlaywrightMigration(files, inventory),
  ...verifyPerformance(files),
]
