import { diagnostic } from './types.ts'
import type { Diagnostic, ProjectShape } from './types.ts'

export const isTestFile = (file: string): boolean =>
  file.endsWith('.test.ts') || file.endsWith('.test.tsx')

// Minimal glob matcher covering the pattern shapes used by the Vitest
// configs in this repository: `**`, `*`, `?` and `{a,b,c}` alternation.
// Implemented locally so the contract needs no new dependency.
const expandBraces = (pattern: string): string[] => {
  const start = pattern.indexOf('{')
  if (start === -1) {
    return [pattern]
  }
  const end = pattern.indexOf('}', start)
  if (end === -1) {
    return [pattern]
  }
  const head = pattern.slice(0, start)
  const tail = pattern.slice(end + 1)
  return pattern
    .slice(start + 1, end)
    .split(',')
    .flatMap((option) => expandBraces(`${head}${option}${tail}`))
}

const globToRegExp = (pattern: string): RegExp => {
  let source = ''
  let index = 0
  while (index < pattern.length) {
    const char = pattern.charAt(index)
    if (char === '*') {
      if (pattern[index + 1] === '*') {
        if (pattern[index + 2] === '/') {
          source += '(?:.*/)?'
          index += 3
        } else {
          source += '.*'
          index += 2
        }
      } else {
        source += '[^/]*'
        index += 1
      }
    } else if (char === '?') {
      source += '[^/]'
      index += 1
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, String.raw`\$&`)
      index += 1
    }
  }
  return new RegExp(`^${source}$`)
}

export const matchesGlob = (file: string, pattern: string): boolean =>
  expandBraces(pattern).some((expanded) => globToRegExp(expanded).test(file))

export const matchesAny = (
  file: string,
  patterns: readonly string[],
): boolean =>
  patterns.some((pattern) => matchesGlob(file, pattern))

type Classification = {
  detectedBy: Map<string, string[]>
  undetected: string[]
  duplicated: string[]
  wrongEnvironment: string[]
}

const domEnvironments = new Set(['happy-dom', 'jsdom'])

export const classifyTestFiles = (
  files: readonly string[],
  projects: readonly ProjectShape[],
): Classification => {
  const detectedBy = new Map<string, string[]>()
  for (const file of files) {
    const owners = projects
      .filter(
        (project) =>
          matchesAny(file, project.include) &&
          !matchesAny(file, project.exclude),
      )
      .map((project) => project.name)
    detectedBy.set(file, owners)
  }
  const undetected = files.filter(
    (file) => (detectedBy.get(file) ?? []).length === 0,
  )
  const duplicated = files.filter(
    (file) => (detectedBy.get(file) ?? []).length > 1,
  )
  const wrongEnvironment = files.filter((file) => {
    if (!file.endsWith('.test.tsx')) {
      return false
    }
    return (detectedBy.get(file) ?? []).some((name) => {
      const project = projects.find((candidate) => candidate.name === name)
      return (
        project !== undefined && !domEnvironments.has(project.environment)
      )
    })
  })
  return { detectedBy, undetected, duplicated, wrongEnvironment }
}

/** 現行の検出契約。Vitest実検出との照合は #1213 で拡張する。 */
export const validateDetection = (
  files: readonly string[],
  projects: readonly ProjectShape[],
): Diagnostic[] => {
  const result = classifyTestFiles(files, projects)
  return [
    ...result.undetected.map((file) =>
      diagnostic('test-undetected', file, 'No CI project detects this test'),
    ),
    ...result.duplicated.map((file) =>
      diagnostic(
        'test-duplicated',
        file,
        'Multiple CI projects detect this test',
      ),
    ),
    ...result.wrongEnvironment.map((file) =>
      diagnostic('test-environment', file, 'TSX test requires a DOM project'),
    ),
  ]
}

const isGlob = (pattern: string): boolean => /[*?{]/.test(pattern)

const validateLiteralIncludes = (
  projects: readonly ProjectShape[],
  allFiles: ReadonlySet<string>,
): Diagnostic[] =>
  projects.flatMap((project) =>
    project.include
      .filter((pattern) => !isGlob(pattern) && !allFiles.has(pattern))
      .map((pattern) =>
        diagnostic('test-include-missing', pattern, project.name),
      ),
  )

const validateDomOnly = (
  files: readonly string[],
  projects: readonly ProjectShape[],
): Diagnostic[] => {
  const node = projects.find((project) => project.name === 'node')
  const dom = projects.find((project) => project.name === 'dom')
  const domOnly = (node?.exclude ?? []).filter(isTestFile)
  if (domOnly.length === 0 || dom === undefined) {
    return [
      diagnostic(
        'test-dom-exclusions',
        'vitest.ci.config.ts',
        'Expected DOM-only exclusions and DOM project',
      ),
    ]
  }
  return domOnly
    .flatMap((pattern) =>
      isGlob(pattern)
        ? files.filter((file) => matchesGlob(file, pattern))
        : [pattern],
    )
    .filter((file) => !matchesAny(file, dom.include))
    .map((file) =>
      diagnostic(
        'test-dom-exclusions',
        file,
        'DOM-only test lacks DOM include',
      ),
    )
}

const validateMutation = (
  files: readonly string[],
  projects: readonly ProjectShape[],
  mutationConfig: string,
): Diagnostic[] => {
  const included = [
    ...mutationConfig.matchAll(/'(src\/[^']+\.test\.ts)'/g),
  ].flatMap((match) => (match[1] === undefined ? [] : [match[1]]))
  if (included.length === 0) {
    return [
      diagnostic(
        'test-mutation-missing',
        'vitest.mutation.config.ts',
        'No mutation test paths found',
      ),
    ]
  }
  const detected = new Set(files)
  return included
    .filter(
      (file) =>
        !detected.has(file) ||
        !projects.some(
          (project) =>
            matchesAny(file, project.include) &&
            !matchesAny(file, project.exclude),
        ),
    )
    .map((file) =>
      diagnostic(
        'test-mutation-missing',
        file,
        'Mutation test is not detected',
      ),
    )
}

/** インベントリと現在のproject定義を照合する。 */
export const validateDiscovery = (
  files: readonly string[],
  allFiles: ReadonlySet<string>,
  projects: readonly ProjectShape[],
  mutationConfig: string,
): Diagnostic[] => {
  const names = projects.map((project) => project.name).toSorted()
  const validNames =
    names.length === 2 && names[0] === 'dom' && names[1] === 'node'
  return [
    ...(validNames
      ? []
      : [
          diagnostic(
            'test-projects',
            'vitest.ci.config.ts',
            `Expected dom and node projects, found ${names.join(', ')}`,
          ),
        ]),
    ...validateDetection(files, projects),
    ...validateLiteralIncludes(projects, allFiles),
    ...validateDomOnly(files, projects),
    ...validateMutation(files, projects, mutationConfig),
  ]
}
