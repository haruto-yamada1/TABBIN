import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

// CI contract for Issue #1207: Context migration must not silently lose
// test detection, coverage thresholds, or fixed-path quality gates.
// The checks below compare the on-disk file inventory with
// vitest.ci.config.ts (the coverage / CI source of truth) and with the
// other gate configs, and exercise the classifier with fictional
// migration fixtures so a detection gap fails here before it fails CI.

const projectRoot = path.resolve(import.meta.dirname, '..', '..')

const readProjectFile = (relativePath: string): string =>
  readFileSync(path.join(projectRoot, relativePath), 'utf8')

const skippedDirectories = new Set([
  '.git',
  '.output',
  '.worktrees',
  '.wxt',
  'coverage',
  'dist',
  'node_modules',
  'playwright-report',
  'storybook-static',
  'test-results',
])

const collectFiles = (relativeRoot: string): string[] => {
  const absoluteRoot = path.join(projectRoot, relativeRoot)
  if (!existsSync(absoluteRoot)) {
    return []
  }
  const files: string[] = []
  const walk = (relativeDir: string) => {
    const entries = readdirSync(path.join(projectRoot, relativeDir), {
      withFileTypes: true,
    })
    for (const entry of entries) {
      const relativePath = `${relativeDir}/${entry.name}`
      if (entry.isDirectory()) {
        if (!skippedDirectories.has(entry.name)) {
          walk(relativePath)
        }
      } else {
        files.push(relativePath)
      }
    }
  }
  walk(relativeRoot)
  return files.toSorted()
}

const isTestFile = (file: string): boolean =>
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

const matchesGlob = (file: string, pattern: string): boolean =>
  expandBraces(pattern).some((expanded) => globToRegExp(expanded).test(file))

const matchesAny = (file: string, patterns: readonly string[]): boolean =>
  patterns.some((pattern) => matchesGlob(file, pattern))

type ProjectShape = {
  name: string
  environment: string | undefined
  include: string[]
  exclude: string[]
}

type Classification = {
  detectedBy: Map<string, string[]>
  undetected: string[]
  duplicated: string[]
  wrongEnvironment: string[]
}

const domEnvironments = new Set(['happy-dom', 'jsdom'])

const classifyTestFiles = (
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
        project !== undefined && !domEnvironments.has(project.environment ?? '')
      )
    })
  })
  return { detectedBy, undetected, duplicated, wrongEnvironment }
}

type CiConfig = {
  test?: {
    coverage?: {
      include?: string[]
      exclude?: string[]
      thresholds?: Record<string, unknown>
    }
    projects?: {
      test?: {
        name?: string
        environment?: string
        include?: string[]
        exclude?: string[]
      }
    }[]
  }
}

const loadCiProjects = async (): Promise<ProjectShape[]> => {
  const configModule = (await import(
    path.join(projectRoot, 'vitest.ci.config.ts')
  )) as { default: CiConfig }
  const projects = configModule.default.test?.projects ?? []
  return projects.map((project) => ({
    name: project.test?.name ?? 'unknown',
    environment: project.test?.environment,
    include: project.test?.include ?? [],
    exclude: project.test?.exclude ?? [],
  }))
}

const loadCiCoverage = async () => {
  const configModule = (await import(
    path.join(projectRoot, 'vitest.ci.config.ts')
  )) as { default: CiConfig }
  return configModule.default.test?.coverage
}

const testFileInventory = (): string[] => {
  const files = [...collectFiles('src'), ...collectFiles('tools')].filter(
    (file) => isTestFile(file),
  )
  // Root-level test files (today only wxt.config.test.ts) are enumerated
  // generically so a new root test cannot escape the inventory either.
  const rootFiles = readdirSync(projectRoot, { withFileTypes: true })
    .filter((entry) => entry.isFile() && isTestFile(entry.name))
    .map((entry) => entry.name)
  return [...files, ...rootFiles].toSorted()
}

const productionFileInventory = (): string[] =>
  collectFiles('src').filter(
    (file) =>
      (file.endsWith('.ts') || file.endsWith('.tsx')) &&
      !isTestFile(file) &&
      !file.endsWith('.stories.ts') &&
      !file.endsWith('.stories.tsx') &&
      !file.endsWith('.d.ts'),
  )

describe('glob matcher used by this contract', () => {
  it('matches the pattern shapes used in vitest.ci.config.ts', () => {
    expect(matchesGlob('src/lib/a/b.test.ts', 'src/lib/**/*.test.ts')).toBe(
      true,
    )
    expect(matchesGlob('src/lib/a.test.ts', 'src/lib/**/*.test.ts')).toBe(true)
    expect(matchesGlob('src/lib/a.test.tsx', 'src/lib/**/*.test.ts')).toBe(
      false,
    )
    expect(
      matchesGlob(
        'src/.cache/x.test.ts',
        '**/.{idea,git,cache,output,temp}/**',
      ),
    ).toBe(true)
    expect(matchesGlob('wxt.config.test.ts', 'wxt.config.test.ts')).toBe(true)
    expect(
      matchesGlob(
        'src/features/x/lib/y.test.ts',
        'src/features/**/lib/**/*.test.ts',
      ),
    ).toBe(true)
  })
})

describe('CI test detection contract (Issue #1207)', () => {
  it('detects every on-disk test file in exactly one project', async () => {
    const projects = await loadCiProjects()
    expect(projects.map((project) => project.name).toSorted()).toEqual([
      'dom',
      'node',
    ])
    const result = classifyTestFiles(testFileInventory(), projects)
    expect(result.undetected).toEqual([])
    expect(result.duplicated).toEqual([])
    expect(result.wrongEnvironment).toEqual([])
  })

  it('keeps every literal include path pointing at an existing file', async () => {
    const projects = await loadCiProjects()
    const missing: string[] = []
    for (const project of projects) {
      for (const pattern of project.include) {
        if (
          !/[*?{]/.test(pattern) &&
          !existsSync(path.join(projectRoot, pattern))
        ) {
          missing.push(`${project.name}: ${pattern}`)
        }
      }
    }
    expect(missing).toEqual([])
  })

  it('assigns files excluded from node as DOM-only to the dom project', async () => {
    const projects = await loadCiProjects()
    const node = projects.find((project) => project.name === 'node')
    const dom = projects.find((project) => project.name === 'dom')
    expect(node).toBeDefined()
    expect(dom).toBeDefined()
    const domOnly = (node?.exclude ?? []).filter((pattern) =>
      isTestFile(pattern),
    )
    expect(domOnly.length).toBeGreaterThan(0)
    const orphans: string[] = []
    for (const pattern of domOnly) {
      if (/[*?{]/.test(pattern)) {
        for (const file of testFileInventory()) {
          if (
            matchesGlob(file, pattern) &&
            !matchesAny(file, dom?.include ?? [])
          ) {
            orphans.push(file)
          }
        }
      } else if (!matchesAny(pattern, dom?.include ?? [])) {
        orphans.push(pattern)
      }
    }
    expect(orphans).toEqual([])
  })

  it('keeps the mutation config files inside the CI-detected set', async () => {
    const projects = await loadCiProjects()
    const result = classifyTestFiles(testFileInventory(), projects)
    const mutationConfig = readProjectFile('vitest.mutation.config.ts')
    const included = [
      ...mutationConfig.matchAll(/'(src\/[^']+\.test\.ts)'/g),
    ].flatMap((match) => (match[1] === undefined ? [] : [match[1]]))
    expect(included.length).toBeGreaterThan(0)
    for (const file of included) {
      expect(result.detectedBy.get(file) ?? []).not.toEqual([])
    }
  })
})

describe('migration fixtures for the detection contract', () => {
  const fixtureProjects: ProjectShape[] = [
    {
      name: 'dom',
      environment: 'happy-dom',
      include: ['src/**/*.test.tsx'],
      exclude: [],
    },
    {
      name: 'node',
      environment: 'node',
      include: ['src/contexts/**/*.test.ts', 'src/lib/**/*.test.ts'],
      exclude: [],
    },
  ]

  it('detects a fictional new Context domain test via the contexts glob', () => {
    const result = classifyTestFiles(
      ['src/contexts/academy/domain/quiz.test.ts'],
      fixtureProjects,
    )
    expect(result.undetected).toEqual([])
    expect(
      result.detectedBy.get('src/contexts/academy/domain/quiz.test.ts'),
    ).toEqual(['node'])
  })

  it('flags a test in a directory no project includes as undetected', () => {
    const result = classifyTestFiles(
      ['src/hooks/useThing.test.ts'],
      fixtureProjects,
    )
    expect(result.undetected).toEqual(['src/hooks/useThing.test.ts'])
  })

  it('flags a file matched by two projects as duplicated', () => {
    const overlapping: ProjectShape[] = [
      ...fixtureProjects,
      {
        name: 'extra',
        environment: 'node',
        include: ['src/lib/**/*.test.ts'],
        exclude: [],
      },
    ]
    const result = classifyTestFiles(['src/lib/a.test.ts'], overlapping)
    expect(result.duplicated).toEqual(['src/lib/a.test.ts'])
  })

  it('flags a tsx test assigned to a node-environment project', () => {
    const wrong: ProjectShape[] = [
      {
        name: 'node',
        environment: 'node',
        include: ['src/**/*.test.tsx'],
        exclude: [],
      },
    ]
    const result = classifyTestFiles(['src/components/W.test.tsx'], wrong)
    expect(result.wrongEnvironment).toEqual(['src/components/W.test.tsx'])
  })
})

const globalFloor = {
  statements: 90,
  branches: 85,
  functions: 90,
  lines: 90,
}

// Per-glob floors recorded from vitest.ci.config.ts at Issue #1207
// baseline (develop 557191d). Lowering or dropping an entry must fail
// this contract; a path migration must move the entry, not delete it.
const perGlobFloors: Record<
  string,
  { statements: number; branches: number; functions: number; lines: number }
> = {
  'src/lib/storage/**': {
    statements: 95,
    branches: 88,
    functions: 90,
    lines: 95,
  },
  'src/lib/background/**': {
    statements: 95,
    branches: 90,
    functions: 95,
    lines: 95,
  },
  'src/features/options/lib/import-export/**': {
    statements: 95,
    branches: 90,
    functions: 95,
    lines: 95,
  },
  'src/features/ai-chat/lib/**': {
    statements: 95,
    branches: 85,
    functions: 95,
    lines: 95,
  },
  'src/features/i18n/**': {
    statements: 90,
    branches: 75,
    functions: 95,
    lines: 90,
  },
  'src/contexts/saved-tabs/domain/**': {
    statements: 92,
    branches: 85,
    functions: 95,
    lines: 92,
  },
  'src/contexts/saved-tabs/application/**': {
    statements: 93,
    branches: 86,
    functions: 94,
    lines: 93,
  },
  'src/contexts/saved-tabs/infrastructure/persistence/**': {
    statements: 87,
    branches: 86,
    functions: 89,
    lines: 87,
  },
  'src/contexts/saved-tabs/presentation/**': {
    statements: 87,
    branches: 79,
    functions: 87,
    lines: 87,
  },
}

describe('coverage threshold contract (Issue #1207)', () => {
  it('keeps the global floor at or above the recorded baseline', async () => {
    const coverage = await loadCiCoverage()
    const thresholds = (coverage?.thresholds ?? {}) as Record<string, unknown>
    for (const [metric, floor] of Object.entries(globalFloor)) {
      expect(
        (thresholds[metric] as number) ?? 0,
        `global ${metric} threshold dropped below ${floor}`,
      ).toBeGreaterThanOrEqual(floor)
    }
  })

  it('keeps every recorded per-glob floor and every glob matches production files', async () => {
    const coverage = await loadCiCoverage()
    const thresholds = (coverage?.thresholds ?? {}) as Record<string, unknown>
    const production = productionFileInventory()
    for (const [glob, floor] of Object.entries(perGlobFloors)) {
      const entry = thresholds[glob] as Record<string, number> | undefined
      expect(entry, `per-glob threshold for ${glob} disappeared`).toBeDefined()
      for (const [metric, value] of Object.entries(floor)) {
        expect(
          entry?.[metric] ?? 0,
          `${glob} ${metric} threshold dropped below ${value}`,
        ).toBeGreaterThanOrEqual(value)
      }
      expect(
        production.some((file) => matchesGlob(file, glob)),
        `per-glob threshold ${glob} matches no production file`,
      ).toBe(true)
    }
  })

  it('requires every per-glob threshold key to be owned by lib, a feature, or a Context', async () => {
    const coverage = await loadCiCoverage()
    const thresholds = (coverage?.thresholds ?? {}) as Record<string, unknown>
    const globs = Object.keys(thresholds).filter((key) => key.includes('/'))
    expect(globs.length).toBeGreaterThan(0)
    for (const glob of globs) {
      expect(
        /^src\/(lib|features|contexts)\//.test(glob),
        `threshold glob ${glob} has no owner prefix`,
      ).toBe(true)
    }
  })
})

// Every coverage exclusion must be classified here with its reason.
// Adding an exclusion without a reason, or removing the reason while
// the exclusion stays, fails this contract (Issue #1207).
const coverageExcludeReasons: Record<string, string> = {
  '**/.worktrees/**': 'nested worktree checkouts are not this tree',
  'e2e/**':
    'Playwright E2E sources are exercised by E2E gates, not unit coverage',
  '.storybook/**': 'Storybook configuration, not production code',
  '**/*.stories.ts': 'Storybook stories are demos, not production code',
  '**/*.stories.tsx': 'Storybook stories are demos, not production code',
  '**/*.fixture.ts': 'test-only fixtures are exercised through their consumers',
  '**/*.fixture.tsx':
    'test-only fixtures are exercised through their consumers',
  '**/*.css': 'stylesheets carry no executable statements',
  'src/components/ui/**': 'generated shadcn-style UI primitives',
  'src/components/ai-elements/**':
    'vendored UI kit; per-file coverage deferred by the config comment',
  'src/components/ModeToggle.tsx':
    'theme primitive excluded until it gets dedicated tests',
  'src/components/ThemeProvider.tsx':
    'theme primitive excluded until it gets dedicated tests',
  'src/constants/defaultColors.ts':
    'constant table previously referenced by a non-src-relative pattern',
  'src/entrypoints/options/main.tsx':
    'entrypoint bootstrap previously referenced by a non-src-relative pattern',
  'src/lib/storybook/**':
    'storybook support library previously referenced by a non-src-relative pattern',
}

describe('coverage exclusion contract (Issue #1207)', () => {
  it('classifies every coverage exclusion with a recorded reason', async () => {
    const coverage = await loadCiCoverage()
    const exclude = coverage?.exclude ?? []
    expect(exclude.length).toBeGreaterThan(0)
    for (const pattern of exclude) {
      expect(
        coverageExcludeReasons[pattern],
        `coverage exclusion ${pattern} has no recorded reason`,
      ).toBeDefined()
    }
    for (const pattern of Object.keys(coverageExcludeReasons)) {
      expect(
        exclude,
        `recorded reason for ${pattern} but the exclusion is gone`,
      ).toContain(pattern)
    }
  })

  it('requires every coverage exclusion to match at least one repository file', async () => {
    const coverage = await loadCiCoverage()
    const exclude = coverage?.exclude ?? []
    const allFiles = [
      ...collectFiles('src'),
      ...collectFiles('tools'),
      ...collectFiles('e2e'),
      ...collectFiles('.storybook'),
    ]
    // Defensive patterns guard trees that only exist in some checkouts
    // (nested worktrees); they may legitimately match nothing here.
    // Extension-class patterns (`**/*.<ext>`) guard a whole file class
    // (e.g. `**/*.stories.ts` while only `.stories.tsx` exists today),
    // so they are exempt as well. Path patterns must always match:
    // a path pattern that matches nothing is how the non-src-relative
    // exclusions fixed in Issue #1207 silently stopped working.
    const defensivePatterns = new Set(['**/.worktrees/**'])
    for (const pattern of exclude) {
      if (defensivePatterns.has(pattern) || pattern.startsWith('**/*.')) {
        continue
      }
      expect(
        allFiles.some((file) => matchesGlob(file, pattern)),
        `coverage exclusion ${pattern} matches no file (dead pattern)`,
      ).toBe(true)
    }
  })

  it('includes unimported production files in the coverage denominator', async () => {
    // In Vitest 5 the coverage denominator is defined by coverage.include:
    // every matching file is reported even when no test imports it.
    const coverage = await loadCiCoverage()
    expect(coverage?.include).toContain('src/**/*.{ts,tsx}')
  })

  it('keeps Context production code inside the coverage denominator', async () => {
    const coverage = await loadCiCoverage()
    const exclude = coverage?.exclude ?? []
    const contextProduction = productionFileInventory().filter((file) =>
      file.startsWith('src/contexts/'),
    )
    expect(contextProduction.length).toBeGreaterThan(0)
    const excluded = contextProduction.filter((file) =>
      matchesAny(file, exclude),
    )
    // Only test fixtures may leave the denominator inside a Context.
    expect(
      excluded.filter(
        (file) =>
          !file.endsWith('.fixture.ts') && !file.endsWith('.fixture.tsx'),
      ),
    ).toEqual([])
  })
})

describe('fixed-path gate inventory (Issue #1207)', () => {
  it('keeps package.json test scripts on the CI config source of truth', () => {
    const scripts = JSON.parse(readProjectFile('package.json'))
      .scripts as Record<string, string>
    for (const name of [
      'test',
      'test:coverage',
      'test:node',
      'test:dom',
      'test:changed',
      'test:related',
    ]) {
      expect(scripts[name], `script ${name} missing`).toBeDefined()
      expect(scripts[name]).toContain('vitest.ci.config.ts')
    }
    expect(scripts['ci:test']).toBeDefined()
    expect(scripts['ci:lint']).toBeDefined()
    expect(scripts['arch:check']).toBeDefined()
    expect(scripts['perf:budget']).toBe(
      'playwright test --config playwright.budget.config.ts --repeat-each=3',
    )
    expect(scripts['quality:check']).toContain(
      'verify:storage-writer-inventory',
    )
    expect(scripts['quality:check']).toContain('arch:check')
  })

  it('keeps the required CI job names in .github/workflows/ci.yml', () => {
    const workflow = parse(readProjectFile('.github/workflows/ci.yml')) as {
      jobs: Record<string, unknown>
    }
    for (const job of [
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
    ]) {
      expect(workflow.jobs[job], `CI job ${job} disappeared`).toBeDefined()
    }
  })

  it('keeps Knip and the architecture guard Context-generic', () => {
    const knip = JSON.parse(readProjectFile('knip.json')) as {
      workspaces: Record<string, { entry: string[]; project: string[] }>
    }
    const root = knip.workspaces['.']
    expect(root).toBeDefined()
    expect(root?.project).toContain('src/contexts/**/*.{ts,tsx}')
    expect(root?.entry).toContain('src/contexts/**/*.{test,stories}.{ts,tsx}')
    const cruiser = readProjectFile('.dependency-cruiser.cjs')
    expect(cruiser).toContain('src/contexts/[^/]+/')
    expect(cruiser).not.toContain('src/contexts/saved-tabs/')
  })

  it('keeps Playwright configs rooted at the e2e directory', () => {
    const configs = [
      'playwright.config.ts',
      'playwright.academy.config.ts',
      'playwright.budget.config.ts',
      'playwright.firefox.config.ts',
      'playwright.indexeddb.config.ts',
      'playwright.loads.config.ts',
      'playwright.release.config.ts',
      'playwright.rendering.config.ts',
      'playwright.visual.config.ts',
    ]
    for (const config of configs) {
      expect(
        readProjectFile(config),
        `${config} no longer points at ./e2e`,
      ).toContain("testDir: './e2e")
    }
  })

  it('keeps the performance budget baseline populated', () => {
    const baseline = JSON.parse(
      readProjectFile('docs/testing/performance-budget-baseline.json'),
    ) as { cases: unknown[] }
    expect(Array.isArray(baseline.cases)).toBe(true)
    expect(baseline.cases.length).toBeGreaterThan(0)
  })
})
