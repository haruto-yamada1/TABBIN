import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { createVitest } from 'vitest/node'

import { requireRecord } from './types.ts'

const discoverConfig = async (root: string, config: string) => {
  const context = await createVitest({
    config: path.join(root, config),
    root,
    run: true,
    watch: false,
    // Discovery does not transform test modules or need the workspace cache.
    fsModuleCache: false,
  })
  try {
    const specs = await context.globTestSpecifications()
    return {
      projects: context.projects.map(({ config, name }) => ({
        name,
        environment: config.environment,
        literalIncludes: config.include
          .filter((pattern) => !/[*?{}[\]()!]/.test(pattern))
          .map((file) => path.resolve(config.dir || config.root, file)),
      })),
      files: specs.map(({ moduleId, project, pool }) => ({
        file: moduleId,
        projectName: project.name,
        pool,
      })),
    }
  } finally {
    await context.close()
  }
}

const readCoverage = async (config: string): Promise<unknown> => {
  const value: unknown = await import(pathToFileURL(config).href)
  const exported = requireRecord(value, 'config module').default
  return requireRecord(requireRecord(exported, 'config').test, 'test').coverage
}

const root = process.cwd()
const ciConfig = 'vitest.ci.config.ts'
const coverage = await readCoverage(path.join(root, ciConfig))
const ci = await discoverConfig(root, ciConfig)
const mutation = await discoverConfig(root, 'vitest.mutation.config.ts')
console.log(JSON.stringify({ ci, mutation, coverage }))
