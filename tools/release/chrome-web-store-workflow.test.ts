import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

type Step = {
  readonly env?: Record<string, string>
  readonly if?: string
  readonly run?: string
  readonly uses?: string
  readonly with?: Record<string, unknown>
}
type Job = {
  readonly environment?: string
  readonly if?: string
  readonly needs?: string | string[]
  readonly permissions: Record<string, string>
  readonly steps: Step[]
}
type Workflow = {
  readonly concurrency: Record<string, unknown>
  readonly jobs: Record<'store' | 'submit' | 'verify', Job>
  readonly on: Record<
    string,
    { readonly inputs: Record<string, { readonly default?: string }> }
  >
  readonly permissions: Record<string, string>
}

const source = readFileSync(
  path.resolve(
    import.meta.dirname,
    '../../.github/workflows/chrome-web-store.yml',
  ),
  'utf8',
)
const workflow: Workflow = parse(source)
const { store, submit, verify } = workflow.jobs
const steps = Object.values(workflow.jobs).flatMap((job) => job.steps)

describe('Chrome Web Store workflow', () => {
  it('starts only by hand and defaults to a read', () => {
    expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch'])
    expect(workflow.on.workflow_dispatch?.inputs.mode?.default).toBe('status')
    expect(verify.if).toBe("github.ref == 'refs/heads/develop'")
    expect(workflow.concurrency['cancel-in-progress']).toBe(false)
  })

  it('gives store credentials only to approved jobs', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' })
    expect(verify.environment).toBeUndefined()
    expect(verify.permissions).toEqual({ actions: 'read', contents: 'read' })
    expect(store.environment).toBe('chrome-web-store-upload')
    expect(submit.environment).toBe('chrome-web-store-publish')
    for (const job of [store, submit]) {
      expect(job.permissions).toEqual({
        contents: 'read',
        'id-token': 'write',
      })
    }
    expect(source).not.toContain('secrets.')
  })

  it('submits only after the upload job and an explicit mode', () => {
    expect(store.needs).toBe('verify')
    expect(submit.needs).toEqual(['verify', 'store'])
    expect(submit.if).toBe("inputs.mode == 'upload-and-submit'")
    const submitters = Object.entries(workflow.jobs).filter(([, job]) =>
      job.steps.some((step) => step.run?.endsWith(' submit')),
    )
    expect(submitters.map(([name]) => name)).toEqual(['submit'])
  })

  it('passes the approved checksum to every store command', () => {
    const commands = [...store.steps, ...submit.steps].filter(
      (step) => step.run !== undefined,
    )
    expect(commands).toHaveLength(3)
    for (const step of commands) {
      expect(step.env?.EXPECTED_SHA256).toMatch(
        /^\$\{\{ needs\.verify\.outputs\.sha256 \}\}$/u,
      )
    }
  })

  it('pins actions and keeps expressions and installs out of shell', () => {
    const uses = steps.flatMap((step) => step.uses ?? [])
    expect(uses.filter((action) => !/@[a-f0-9]{40}$/u.test(action))).toEqual([])
    const commands = steps.flatMap((step) => step.run ?? [])
    expect(
      commands.filter((command) => /\$\{\{|install/u.test(command)),
    ).toEqual([])
  })

  it('leaves no credentials on disk', () => {
    const settings = (action: string, name: string): unknown[] =>
      steps
        .filter((step) => step.uses?.startsWith(`${action}@`))
        .map((step) => step.with?.[name])
    expect(settings('actions/checkout', 'persist-credentials')).toEqual([
      false,
      false,
      false,
    ])
    expect(
      settings('google-github-actions/auth', 'create_credentials_file'),
    ).toEqual([false, false])
    expect(source).not.toContain('credentials_json')
  })
})
