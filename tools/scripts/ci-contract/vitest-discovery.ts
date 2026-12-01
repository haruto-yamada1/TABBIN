import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import path from 'node:path'

import { requireRecord, requireString, requireStringList } from './types.ts'
import type { CoverageShape } from './types.ts'

export type Project = {
  readonly name: string
  readonly environment: string
  readonly literalIncludes: readonly string[]
}

type TestFile = {
  readonly file: string
  readonly projectName: string
  readonly pool: string
}

export type Discovery = {
  readonly projects: readonly Project[]
  readonly files: readonly TestFile[]
}

const normalizeFile = (root: string, file: string): string => {
  const portable = file.replaceAll('\\', '/')
  const portableRoot = root.replaceAll('\\', '/')
  const windows =
    portableRoot.startsWith('//') || !path.posix.isAbsolute(portableRoot)
  const paths = windows ? path.win32 : path.posix
  if (!paths.isAbsolute(portable)) {
    throw new Error(`Vitest returned a non-absolute path: ${file}`)
  }
  const relative = paths.relative(portableRoot, portable).replaceAll('\\', '/')
  if (
    !relative ||
    relative === '..' ||
    relative.startsWith('../') ||
    paths.isAbsolute(relative)
  ) {
    throw new Error(`Vitest discovered a file outside the repository: ${file}`)
  }
  return relative
}

const readDiscovery = (
  value: unknown,
  root: string,
  label: string,
): Discovery => {
  const { projects, files } = requireRecord(value, label)
  if (
    !Array.isArray(projects) ||
    !projects.length ||
    !Array.isArray(files) ||
    !files.length
  ) {
    throw new Error(
      `Vitest returned an empty or invalid ${label} discovery result`,
    )
  }
  return {
    projects: projects.map((entry: unknown) => {
      const project = requireRecord(entry, 'project')
      if (typeof project.name !== 'string') {
        throw new TypeError('project.name must be a string')
      }
      return {
        name: project.name,
        environment: requireString(project.environment, 'project.environment'),
        literalIncludes: requireStringList(
          project.literalIncludes,
          'project.literalIncludes',
        ).map((file) => normalizeFile(root, file)),
      }
    }),
    files: files.map((entry: unknown) => {
      const spec = requireRecord(entry, 'test specification')
      if (typeof spec.projectName !== 'string') {
        throw new TypeError('specification.projectName must be a string')
      }
      return {
        file: normalizeFile(
          root,
          requireString(spec.file, 'specification.file'),
        ),
        projectName: spec.projectName,
        pool: requireString(spec.pool, 'specification.pool'),
      }
    }),
  }
}

const parseCoverage = (value: unknown): CoverageShape => {
  const coverage = requireRecord(value, 'coverage')
  return {
    include: requireStringList(coverage.include, 'coverage.include'),
    exclude: requireStringList(coverage.exclude, 'coverage.exclude'),
    thresholds: requireRecord(coverage.thresholds, 'coverage.thresholds'),
  }
}

export const parseDiscovery = (root: string, output: string) => {
  const value: unknown = JSON.parse(output)
  const { ci, mutation, coverage } = requireRecord(value, 'Vitest discovery')
  return {
    ci: readDiscovery(ci, root, 'CI'),
    mutation: readDiscovery(mutation, root, 'mutation'),
    coverage: parseCoverage(coverage),
  }
}

export const verifyDiscoveryOutput = (
  root: string,
  result: {
    status: number | null
    stdout: string
    stderr: string
    error?: Error | undefined
  },
) => {
  if (result.status !== 0 || result.error) {
    throw new Error(
      `Vitest discovery exited with ${String(result.status)}: ${result.error?.message ?? result.stderr.trim()}`,
    )
  }
  return parseDiscovery(root, result.stdout)
}

export const discoverTests = (root: string) => {
  const actualRoot = realpathSync(root)
  const result = spawnSync(
    process.execPath,
    [path.join(import.meta.dirname, 'vitest-discovery-worker.ts')],
    {
      cwd: actualRoot,
      // Match Vitest's CLI environment before any config module is loaded.
      env: {
        ...process.env,
        TEST: 'true',
        VITEST: 'true',
        NODE_ENV: process.env.NODE_ENV ?? 'test',
      },
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      timeout: 30_000,
    },
  )
  return verifyDiscoveryOutput(actualRoot, result)
}
