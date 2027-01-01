import { spawnSync } from 'node:child_process'
import {
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const workflow = parse(readFileSync('.github/workflows/ci.yml', 'utf8'))
const shards = workflow.jobs['full-e2e']
const coverage = workflow.jobs['full-e2e-coverage']

describe('Full Playwright CI', () => {
  it('discovers every extension and story spec even if the default filters change', () => {
    const list = spawnSync('bun', ['run', 'e2e', '--list', '--reporter=json'], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, CI: 'true' },
    })
    expect(list.status).toBe(0)
    const { suites } = JSON.parse(list.stdout) as {
      suites: { file: string }[]
    }
    const files = globSync('**/*.{extension,story}.spec.ts', { cwd: 'e2e' })
    expect(files.length).toBeGreaterThan(0)
    expect(suites.map(({ file }) => file).toSorted()).toEqual(files.toSorted())
  })

  it('runs the default suite on every develop push and checks coverage even on failures', () => {
    expect(workflow.on.push.branches).toContain('develop')
    expect(shards.if).toBe(
      "github.event_name == 'workflow_dispatch' || (github.event_name == 'push' && github.ref == 'refs/heads/develop')",
    )
    expect(shards.strategy).toEqual({
      'fail-fast': false,
      matrix: { shard: [1, 2, 3, 4] },
    })
    expect(shards.env.E2E_SHARD).toBe(`\${{ matrix.shard }}`)
    expect(shards.steps).toContainEqual({
      name: expect.any(String),
      run: 'bun run e2e --shard="$E2E_SHARD/4" --reporter=line,./tools/testing/full-e2e-reporter.ts',
    })
    expect(coverage.needs).toBe('full-e2e')
    expect(coverage.if).toBe(
      `\${{ !cancelled() && needs.full-e2e.result != 'skipped' }}`,
    )
    expect(coverage.steps).toContainEqual({
      name: expect.any(String),
      env: { E2E_LIST_ONLY: 'true' },
      run: 'bun run e2e --list --reporter=./tools/testing/full-e2e-reporter.ts',
    })
    for (const job of [shards, coverage]) {
      expect(job['continue-on-error']).toBeUndefined()
      for (const step of job.steps) {
        expect(step['continue-on-error']).toBeUndefined()
      }
    }
    expect(workflow.jobs['build-artifacts'].steps).toContainEqual({
      name: expect.any(String),
      if: "github.event_name == 'pull_request'",
      run: 'bun run e2e --project=extension e2e/capture-safety.extension.spec.ts --reporter=line',
    })
  })

  it.each([
    ['complete', ['d', 'b', 'a', 'c'], 0],
    ['missing shard', ['a', 'b', 'c'], 1],
    ['same count, duplicate instead of missing test', ['a', 'b', 'c', 'a'], 1],
    ['extra test', ['a', 'b', 'c', 'd\ne'], 1],
  ] as const)('checks the real comparison step for %s', (_, files, status) => {
    const step = coverage.steps.find(
      (item: { name?: string }) =>
        item.name === 'Require every test exactly once',
    )
    expect(step.if).toBeUndefined()
    const cwd = mkdtempSync(join(tmpdir(), 'full-e2e-'))
    try {
      mkdirSync(join(cwd, 'completed'))
      writeFileSync(join(cwd, 'expected.txt'), 'a\nb\nc\nd\n')
      for (const [index, file] of files.entries()) {
        writeFileSync(
          join(cwd, 'completed', `shard-${index + 1}.txt`),
          `${file}\n`,
        )
      }
      expect(spawnSync('bash', ['-e', '-c', step.run], { cwd }).status).toBe(
        status,
      )
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  })
})
