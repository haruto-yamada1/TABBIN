import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const projectRoot = path.resolve(import.meta.dirname, '..', '..')
const read = (file: string): string =>
  readFileSync(path.join(projectRoot, file), 'utf8')

type WorkflowStep = {
  id?: string
  run?: string
  if?: string
  uses?: string
  with?: Record<string, unknown>
}
type WorkflowJob = {
  needs?: string
  concurrency?: Record<string, unknown>
  if?: string
  outputs?: Record<string, string>
  permissions?: Record<string, string>
  steps: WorkflowStep[]
}
type ReleaseWorkflow = {
  jobs: Record<'candidate' | 'build' | 'publish' | 'release-pr', WorkflowJob>
  on: {
    push: { branches: string[] }
    workflow_dispatch: {
      inputs: { operation: { default: string; options: string[] } }
    }
  }
  permissions: Record<string, string>
}

const workflowText = read('.github/workflows/release-please.yml')
const workflow = parse(workflowText) as ReleaseWorkflow
const config = JSON.parse(read('release-please-config.json')) as {
  'always-update': boolean
  'bootstrap-sha': string
  'commit-search-depth': number
  'include-component-in-tag': boolean
  'include-v-in-tag': boolean
  packages: Record<string, Record<string, unknown>>
}

const releaseSteps = (job: WorkflowJob): WorkflowStep[] =>
  job.steps.filter((step) =>
    step.uses?.startsWith('googleapis/release-please-action@'),
  )

describe('Release Please contract', () => {
  it('keeps package.json as the version that the manifest mirrors', () => {
    const { version } = JSON.parse(read('package.json')) as { version: string }

    expect(JSON.parse(read('.release-please-manifest.json'))).toEqual({
      '.': version,
    })
  })

  it('continues the existing v-less tags from 2.0.20', () => {
    expect(config['include-v-in-tag']).toBe(false)
    expect(config['include-component-in-tag']).toBe(false)
    // 2.0.20 のタグが指す develop の commit。
    expect(config['bootstrap-sha']).toBe(
      '0625ad924b59c4d5bad4d9b31570c55f742584b1',
    )
    // 導入時点でタグから516 commit あり、既定の500では起点に届かない。
    expect(config['commit-search-depth']).toBeGreaterThan(1000)
    expect(Object.keys(config.packages)).toEqual(['.'])
    expect(config.packages['.']?.['release-type']).toBe('node')
  })

  it('only maintains the Release PR on a develop push', () => {
    const job = workflow.jobs['release-pr']
    const steps = releaseSteps(job)

    expect(workflow.on.push).toEqual({ branches: ['develop'] })
    expect(steps).toHaveLength(1)
    expect(steps[0]?.with).toEqual({
      'skip-github-release': true,
      'target-branch': 'develop',
    })
  })

  it('tags only when a person dispatches publish on develop', () => {
    const job = workflow.jobs.publish
    const steps = releaseSteps(job)

    expect(workflow.on.workflow_dispatch.inputs.operation).toMatchObject({
      default: 'release-pr',
      options: ['release-pr', 'publish'],
    })
    for (const condition of [
      "github.ref == 'refs/heads/develop'",
      "github.event_name == 'workflow_dispatch'",
      "inputs.operation == 'publish'",
    ]) {
      expect(job.if).toContain(condition)
    }
    expect(job.if).not.toContain('||')
    expect(steps).toHaveLength(1)
    expect(steps[0]?.with).toEqual({
      'skip-github-pull-request': true,
      'target-branch': 'develop',
    })
    expect(Object.keys(job.outputs ?? {})).toEqual([
      'release_created',
      'tag_name',
      'sha',
    ])
  })

  it('keeps a queued publish and confines write access to the two jobs', () => {
    expect(Object.keys(workflow.on)).toEqual(['push', 'workflow_dispatch'])
    expect(workflow.permissions).toEqual({ contents: 'read' })
    // 同じ group だと、待機中の publish が後の push に置き換えられて取り消される。
    expect(workflow.jobs['release-pr'].concurrency).toEqual({
      'cancel-in-progress': false,
      group: 'release-please-pr',
    })
    expect(workflow.jobs.publish.concurrency).toEqual({
      'cancel-in-progress': false,
      group: 'release-please-publish',
    })
    expect(Object.keys(workflow.jobs).toSorted()).toEqual([
      'build',
      'candidate',
      'publish',
      'release-pr',
    ])
    for (const job of [workflow.jobs['release-pr'], workflow.jobs.publish]) {
      expect(job.permissions).toEqual({
        contents: 'write',
        issues: 'write',
        'pull-requests': 'write',
      })
    }
    for (const job of Object.values(workflow.jobs)) {
      for (const step of job.steps.filter((item) => item.uses)) {
        expect(step.uses).toMatch(/@[0-9a-f]{40}$/u)
      }
    }
    expect(workflowText).not.toContain('secrets.')
  })

  it('requires a successful read-only gate before tagging or attaching', () => {
    const { candidate, build, publish } = workflow.jobs
    expect(candidate.permissions).toEqual({
      contents: 'read',
      issues: 'read',
      'pull-requests': 'read',
    })
    expect(build.permissions).toEqual({ contents: 'read' })
    expect(build.needs).toBe('candidate')
    expect(publish.needs).toBe('build')
    for (const job of [candidate, publish]) {
      expect(job.if).toContain("github.repository == 'haruto-yamada1/TABBIN'")
      expect(job.if).toContain('github.ref_protected')
      expect(job.if).toContain("github.ref == 'refs/heads/develop'")
      expect(job.if).toContain("github.event_name == 'workflow_dispatch'")
      expect(job.if).toContain("inputs.operation == 'publish'")
    }
    expect(publish.if).toContain("needs.build.result == 'success'")
    for (const job of [candidate, build, publish]) {
      expect(job.steps[0]?.with?.['persist-credentials']).toBe(false)
    }
    expect(build.steps[0]?.with?.ref).toContain('needs.candidate.outputs.sha')
    const sequence = (job: WorkflowJob) =>
      job.steps.map((step) => step.uses ?? step.run).join('\n')
    expect(sequence(build)).toMatch(
      /bun install --frozen-lockfile[\s\S]+bun run release:zip[\s\S]+prepareRelease\.ts[\s\S]+actions\/upload-artifact/u,
    )
    expect(sequence(publish)).toMatch(
      /download-artifact[\s\S]+publishRelease\.ts check[\s\S]+release-please-action[\s\S]+publishRelease\.ts attach/u,
    )
    expect(releaseSteps(publish)[0]?.if).toContain(
      "steps.check.outputs.create == 'true'",
    )
    expect(publish.steps[0]?.with?.ref).toContain('needs.build.outputs.sha')
    expect(
      publish.steps.find((step) =>
        step.uses?.startsWith('actions/download-artifact@'),
      )?.with?.['artifact-ids'],
    ).toContain('needs.build.outputs.artifact')
    expect(sequence(publish)).not.toContain('bun install')
    expect(workflowText).not.toContain('continue-on-error')
    expect(workflowText).not.toContain('pull_request_target')
  })

  it('leaves the generated branch and changelog to Release Please', () => {
    // CHANGELOG に載らない変更だけの push でも、Release PR を最新の develop に合わせる。
    expect(config['always-update']).toBe(true)
    expect(read('.github/workflows/update-pr-branches.yml')).toContain(
      "pull.head.ref.startsWith('release-please--')",
    )
    // 生成される箇条書きは oxfmt の書式と違うため、整形の対象にしない。
    expect(
      (JSON.parse(read('.oxfmtrc.json')) as { ignorePatterns: string[] })
        .ignorePatterns,
    ).toContain('CHANGELOG.md')
  })
})
