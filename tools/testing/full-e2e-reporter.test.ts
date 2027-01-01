import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const cli = resolve('node_modules/@playwright/test/cli.js')
const playwright = resolve('node_modules/@playwright/test/index.mjs')
const reporter = resolve('tools/testing/full-e2e-reporter.ts')

describe('full E2E inventory', () => {
  it('matches real Playwright IDs across listing and retries, and fails on a skipped test', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'e2e-inventory-'))
    const run = (args: string[], env: Record<string, string> = {}) =>
      spawnSync(
        process.execPath,
        [cli, 'test', `--reporter=${reporter}`, ...args],
        {
          cwd,
          env: { PATH: process.env.PATH, ...env },
          encoding: 'utf8',
        },
      )
    try {
      writeFileSync(
        join(cwd, 'example.spec.ts'),
        `
        import { test, expect } from ${JSON.stringify(playwright)}
        test('retry', async ({}, info) => { expect(info.retry).toBe(1) })
        test('optional', () => { test.skip(process.env.SKIP_CASE === 'true') })
      `,
      )
      const list = run(['--list'], { E2E_LIST_ONLY: 'true' })
      expect(list.status).toBe(0)
      const expected = readFileSync(join(cwd, 'expected.txt'), 'utf8')
      expect(expected.trim().split('\n')).toHaveLength(2)

      const args = ['--shard=1/1', '--retries=1']
      const all = run(args)
      expect(all.status).toBe(0)
      const completed = () => readFileSync(join(cwd, 'shard-1.txt'), 'utf8')
      expect(completed()).toBe(expected)

      const skipped = run(args, { SKIP_CASE: 'true' })
      expect(skipped.status).toBe(1)
      expect(skipped.stderr).toContain('Only 1 of 2')
      expect(completed()).toContain('retry')
      expect(completed()).not.toContain('optional')
    } finally {
      rmSync(cwd, { force: true, recursive: true })
    }
  })
})
