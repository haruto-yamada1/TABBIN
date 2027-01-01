import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

type Step = {
  name?: string
  if?: string
  run?: string
  env?: Record<string, string>
  'continue-on-error'?: boolean
}

const workflow = parse(
  readFileSync('.github/workflows/academy-quality.yml', 'utf8'),
) as {
  on: Record<string, unknown>
  jobs: Record<string, { 'continue-on-error'?: boolean; steps: Step[] }>
}
const job = workflow.jobs['academy-firefox']
const steps = job?.steps ?? []
const findStep = (command: string) =>
  steps.findIndex((step) => step.run?.includes(command))

describe('Academy Firefox release rehearsal workflow', () => {
  it('runs on the weekly schedule and by manual dispatch', () => {
    expect(Object.keys(workflow.on)).toEqual(
      expect.arrayContaining(['schedule', 'workflow_dispatch']),
    )
  })

  it('builds the Firefox extension before the smoke that loads the prepared build', () => {
    const install = findStep('bun install --frozen-lockfile')
    const build = findStep('bun run build:firefox')
    const smoke = findStep(
      'bun run test:firefox:smoke e2e/firefox.extension.academy.spec.ts',
    )
    expect(install).toBeGreaterThanOrEqual(0)
    expect(build, 'the smoke does not build the extension').toBeGreaterThan(
      install,
    )
    expect(smoke).toBeGreaterThan(build)
  })

  it('fails the job when the build or the smoke fails', () => {
    expect(job?.['continue-on-error']).toBeUndefined()
    for (const command of ['bun run build:firefox', 'test:firefox:smoke']) {
      const step = steps[findStep(command)]
      expect(step).toBeDefined()
      expect(step?.if).toBeUndefined()
      expect(step?.['continue-on-error']).toBeUndefined()
    }
    expect(
      steps[findStep('test:firefox:smoke')]?.env?.FIREFOX_EXTENSION_SMOKE,
    ).toBe('1')
  })
})
