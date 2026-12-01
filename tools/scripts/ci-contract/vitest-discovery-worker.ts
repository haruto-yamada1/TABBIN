import path from 'node:path'

import { createVitest } from 'vitest/node'

const discoverConfig = async (root: string, config: string) => {
  const context = await createVitest({
    config: path.join(root, config),
    root,
    run: true,
    watch: false,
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

const root = process.cwd()
const ci = await discoverConfig(root, 'vitest.ci.config.ts')
const mutation = await discoverConfig(root, 'vitest.mutation.config.ts')
console.log(JSON.stringify({ ci, mutation }))
