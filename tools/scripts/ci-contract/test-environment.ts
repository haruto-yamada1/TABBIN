import { diagnostic } from './types.ts'
import type { Diagnostic } from './types.ts'

type Environment = 'node' | 'dom'

export const isDomEnvironment = (environment: string): boolean =>
  environment === 'happy-dom' || environment === 'jsdom'

// Vitest 5.1 reads the first directive in the source, including its Jest alias.
// The public files-only APIs expose the project default but not this override.
const overridePattern = /@(?:vitest|jest)-environment\s+([\w-]+)\b/
const expectationPattern =
  /^[ \t]*(?:\/\/|\/\*|\*)[ \t]*@tabbin-test-environment[ \t]+([^\s*]+)/m

const environmentKind = (name: string): Environment | undefined => {
  if (isDomEnvironment(name)) {
    return 'dom'
  }
  return name === 'node' ? name : undefined
}

const expectedKind = (
  file: string,
  declared: Environment | undefined,
  override: Environment | undefined,
): Environment => {
  if (/^src\/contexts\/[^/]+\/(?:domain|application)\//.test(file)) {
    return 'node'
  }
  if (declared) {
    return declared
  }
  if (file.endsWith('.dom.test.ts')) {
    return 'dom'
  }
  if (file.endsWith('.test.tsx')) {
    return file.endsWith('.node.test.tsx') ? 'node' : 'dom'
  }
  return override ?? 'node'
}

export const validateTestEnvironment = (
  file: string,
  source: string,
  project: string,
  environment: string,
): Diagnostic[] => {
  const declared = expectationPattern.exec(source)?.[1]
  const override = overridePattern.exec(source)?.[1]
  if (declared !== undefined && declared !== 'node' && declared !== 'dom') {
    return [
      diagnostic(
        'test-environment',
        file,
        `Unknown expected environment ${declared}`,
      ),
    ]
  }

  const expected = expectedKind(
    file,
    declared,
    override ? environmentKind(override) : undefined,
  )
  if (
    environmentKind(override ?? environment) === expected &&
    (!declared || declared === expected)
  ) {
    return []
  }
  return [
    diagnostic(
      'test-environment',
      file,
      `Expected ${expected}, found ${override ?? environment} (project ${project}: ${environment})`,
    ),
  ]
}
