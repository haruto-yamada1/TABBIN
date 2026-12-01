import { testOwner } from './inventory.ts'
import {
  isDomEnvironment,
  validateTestEnvironment,
} from './test-environment.ts'
import { diagnostic } from './types.ts'
import type { Diagnostic } from './types.ts'
import type { Discovery } from './vitest-discovery.ts'

const configPath = 'vitest.ci.config.ts'
const mutationPath = 'vitest.mutation.config.ts'

const validateIncludes = (discovery: Discovery, config: string): Diagnostic[] =>
  discovery.projects.flatMap((project) => {
    const detected = new Set(
      discovery.files
        .filter((file) => file.projectName === project.name)
        .map((file) => file.file),
    )
    return project.literalIncludes
      .filter((file) => !detected.has(file))
      .map((pattern) =>
        diagnostic(
          'test-include-missing',
          pattern,
          `${config}: ${project.name}`,
        ),
      )
  })

const validateProjects = (discovery: Discovery): Diagnostic[] => {
  const names = discovery.projects.map((project) => project.name).toSorted()
  return [
    ...(names.length === 2 && names[0] === 'dom' && names[1] === 'node'
      ? []
      : [
          diagnostic(
            'test-projects',
            configPath,
            `Expected dom and node projects, found ${names.join(', ')}`,
          ),
        ]),
    ...discovery.projects.flatMap(({ name, environment }) =>
      (name === 'node' && environment !== 'node') ||
      (name === 'dom' && !isDomEnvironment(environment))
        ? [
            diagnostic(
              'test-project-environment',
              configPath,
              `${name} has environment ${environment}`,
            ),
          ]
        : [],
    ),
  ]
}

const validateSpecifications = (
  discovered: ReadonlyMap<string, Discovery['files']>,
  units: ReadonlySet<string>,
  projects: ReadonlyMap<string, string>,
  readSource: (file: string) => string,
): Diagnostic[] => {
  const diagnostics: Diagnostic[] = []
  for (const [file, specs] of discovered) {
    if (specs.length > 1) {
      diagnostics.push(
        diagnostic(
          'test-duplicated',
          file,
          `Detected by ${specs.map((spec) => spec.projectName).join(', ')}`,
        ),
      )
    }
    if (!units.has(file)) {
      diagnostics.push(
        diagnostic(
          'test-unexpected',
          file,
          `CI Vitest detected a file outside the unit inventory (owner: ${testOwner(file) ?? 'unclassified'})`,
        ),
      )
      continue
    }
    for (const spec of specs) {
      const environment = projects.get(spec.projectName)
      if (
        environment === undefined ||
        spec.pool === 'browser' ||
        spec.pool === 'typescript'
      ) {
        diagnostics.push(
          diagnostic(
            'test-projects',
            file,
            `Unsupported specification ${spec.projectName}/${spec.pool}`,
          ),
        )
        continue
      }
      diagnostics.push(
        ...validateTestEnvironment(
          file,
          readSource(file),
          spec.projectName,
          environment,
        ),
      )
    }
  }

  return diagnostics
}

export const validateDiscovery = (
  inventory: readonly string[],
  ci: Discovery,
  mutation: Discovery,
  readSource: (file: string) => string,
): Diagnostic[] => {
  const diagnostics = [
    ...validateProjects(ci),
    ...validateIncludes(ci, configPath),
    ...validateIncludes(mutation, mutationPath),
  ]
  const projects = new Map(
    ci.projects.map((project) => [project.name, project.environment]),
  )
  const discovered = Map.groupBy(ci.files, (spec) => spec.file)
  const units = new Set<string>()
  for (const file of inventory) {
    const owner = testOwner(file)
    if (owner === 'Vitest') {
      units.add(file)
    }
    if (owner === 'unknown') {
      diagnostics.push(
        diagnostic(
          'test-unclassified',
          file,
          'Test file type has no assigned runner',
        ),
      )
    }
  }

  for (const file of units) {
    if (!discovered.has(file)) {
      diagnostics.push(
        diagnostic('test-undetected', file, 'No CI project detects this test'),
      )
    }
  }

  diagnostics.push(
    ...validateSpecifications(discovered, units, projects, readSource),
  )

  for (const { file } of mutation.files) {
    if (!units.has(file) || !discovered.has(file)) {
      diagnostics.push(
        diagnostic(
          'test-mutation-missing',
          file,
          'Mutation test is not detected by CI',
        ),
      )
    }
  }
  return diagnostics
}
