import { describe, expect, it } from 'vitest'

import { validateDiscovery } from './discovery.ts'
import type { ProjectShape } from './types.ts'

const domFile = 'src/features/example/dom.test.ts'
const nodeFile = 'src/contexts/example/domain/example.test.ts'
const files = [domFile, nodeFile]
const projects: ProjectShape[] = [
  {
    name: 'dom',
    environment: 'happy-dom',
    include: [domFile],
    exclude: [],
  },
  {
    name: 'node',
    environment: 'node',
    include: ['src/**/*.test.ts'],
    exclude: [domFile],
  },
]
const mutation = `include: ['${nodeFile}']`

const validate = (
  candidates: readonly string[],
  config: readonly ProjectShape[],
  mutationConfig = mutation,
) =>
  validateDiscovery(candidates, new Set(candidates), config, mutationConfig)

describe('test discovery policy diagnostics', () => {
  it('accepts the intended node and DOM partition', () => {
    expect(validate(files, projects)).toEqual([])
  })

  it('rejects a missing literal include path', () => {
    expect(validate([nodeFile], projects)).toContainEqual(
      expect.objectContaining({
        code: 'test-include-missing',
        path: domFile,
      }),
    )
  })

  it('rejects orphaned DOM-only exclusions', () => {
    const config = projects.map((project) =>
      project.name === 'dom' ? { ...project, include: [] } : project,
    )
    expect(validate(files, config)).toContainEqual(
      expect.objectContaining({
        code: 'test-dom-exclusions',
        path: domFile,
      }),
    )
  })

  it('rejects mutation tests missing from the CI inventory', () => {
    const missing = 'src/contexts/example/domain/missing.test.ts'
    expect(validate(files, projects, `include: ['${missing}']`)).toContainEqual(
      expect.objectContaining({
        code: 'test-mutation-missing',
        path: missing,
      }),
    )
  })
})
