import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

type Workflow = {
  on: Record<string, unknown>
  jobs: Record<string, { if?: string; steps: { run?: string }[] }>
}

const workflow = parse(
  readFileSync('.github/workflows/academy-quality.yml', 'utf8'),
) as Workflow

describe('Academy Quality workflow', () => {
  it('keeps the Chromium integration on the weekly schedule and manual dispatch', () => {
    expect(Object.keys(workflow.on)).toEqual(
      expect.arrayContaining(['schedule', 'workflow_dispatch']),
    )
    const job = workflow.jobs['academy-chromium']
    expect(job?.if).toBeUndefined()
    expect(job?.steps.map((step) => step.run)).toContain('bun run academy:e2e')
  })

  // Native Firefox Academy is verified on every PR and push by the
  // `Firefox Native Release Smoke` job in ci.yml, which
  // release-smoke-workflow.test.ts pins. A second run here only duplicates it.
  it('does not repeat the native Firefox smoke that CI runs on every PR', () => {
    const commands = Object.values(workflow.jobs)
      .flatMap((job) => job.steps)
      .map((step) => step.run ?? '')
      .join('\n')
    expect(commands).not.toMatch(/firefox/iu)
  })
})
