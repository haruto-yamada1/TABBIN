import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

import { describe, expect, it, vi } from 'vitest'
import { parse } from 'yaml'

const workflow = parse(
  readFileSync('.github/workflows/security-audit.yml', 'utf8'),
)
const job = workflow.jobs['track-failure']
const script: string = job.steps[0].with.script

type Issue = {
  number: number
  title: string
  body: string
  state: 'open' | 'closed'
  user: { login: string }
  pull_request?: object
}

/** GitHub の Issue を模した保存先。複数回の実行で同じ Issue を使うことを確かめる。 */
function createRepository(initial: Issue[] = []) {
  const issues = [...initial]
  const comments: string[] = []
  const rest = {
    issues: {
      listForRepo: vi.fn(),
      create: vi.fn(async (input: { title: string; body: string }) => {
        const number = 100 + issues.length
        issues.push({
          number,
          title: input.title,
          body: input.body,
          state: 'open',
          user: { login: 'github-actions[bot]' },
        })
        return { data: { number } }
      }),
      createComment: vi.fn(async ({ body }: { body: string }) => {
        comments.push(body)
      }),
      update: vi.fn(
        async ({
          issue_number,
          ...changes
        }: Partial<Issue> & { issue_number: number }) => {
          const issue = issues.find((item) => item.number === issue_number)
          Object.assign(issue ?? {}, changes)
        },
      ),
    },
  }
  const github = { rest, paginate: vi.fn(async () => issues) }
  const audit = (result: string, runId = 1) =>
    runInNewContext(`(async () => {${script}\n})()`, {
      github,
      core: { info: vi.fn(), notice: vi.fn() },
      context: {
        repo: { owner: 'owner', repo: 'repo' },
        serverUrl: 'https://github.com',
        runId,
      },
      process: { env: { AUDIT_RESULT: result } },
    })
  return { issues, comments, github, audit }
}

describe('scheduled audit failure tracking', () => {
  it.each(['failure', 'cancelled', 'skipped'])(
    'opens one issue when the audit result is %s',
    async (result) => {
      const { issues, github, audit } = createRepository()
      await audit(result, 7)
      expect(issues).toHaveLength(1)
      expect(issues[0]?.title).toContain('失敗しています')
      expect(issues[0]?.body).toContain(
        'https://github.com/owner/repo/actions/runs/7',
      )
      expect(github.rest.issues.create).toHaveBeenCalledWith(
        expect.objectContaining({ labels: ['security'] }),
      )
    },
  )

  it('updates the same issue on repeated failures without adding comments', async () => {
    const { issues, comments, audit } = createRepository()
    await audit('failure', 1)
    const since = /since=\S+/.exec(issues[0]?.body ?? '')?.[0] ?? 'missing'
    await audit('failure', 2)
    expect(issues).toHaveLength(1)
    expect(comments).toEqual([])
    expect(issues[0]?.body).toContain('/actions/runs/2')
    expect(since).not.toBe('missing')
    expect(issues[0]?.body).toContain(since)
  })

  it('closes the issue on recovery once and reopens the same one next time', async () => {
    const { issues, comments, github, audit } = createRepository()
    await audit('failure', 1)
    await audit('success', 2)
    await audit('success', 3)
    expect(github.rest.issues.update).toHaveBeenCalledTimes(1)
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({
      state: 'closed',
      state_reason: 'completed',
      title: expect.stringContaining('復旧しました'),
    })
    expect(comments).toEqual([expect.stringContaining('/actions/runs/2')])
    await audit('failure', 4)
    expect(issues).toHaveLength(1)
    expect(issues[0]?.state).toBe('open')
    expect(issues[0]?.title).toContain('失敗しています')
    expect(comments).toHaveLength(2)
    await audit('success', 5)
    expect(issues).toHaveLength(1)
    expect(issues[0]?.state).toBe('closed')
    expect(comments).toHaveLength(3)
  })

  it('leaves an issue open that someone reopened after the recovery', async () => {
    const { issues, comments, audit } = createRepository()
    await audit('failure')
    await audit('success')
    Object.assign(issues[0] ?? {}, { state: 'open' })
    await audit('success')
    expect(issues[0]?.state).toBe('open')
    expect(comments).toHaveLength(1)
  })

  it('closes only the tracking issue, not other open bot issues', async () => {
    const other: Issue = {
      number: 1,
      title: 'other',
      body: 'unrelated',
      state: 'open',
      user: { login: 'github-actions[bot]' },
    }
    const { issues, audit } = createRepository([other])
    await audit('failure')
    await audit('success')
    expect(issues.map(({ state }) => state)).toEqual(['open', 'closed'])
  })

  it('retries the close when GitHub rejected it', async () => {
    const { issues, github, audit } = createRepository()
    await audit('failure')
    github.rest.issues.update.mockRejectedValueOnce(new Error('denied'))
    await expect(audit('success')).rejects.toThrow('denied')
    expect(issues[0]?.state).toBe('open')
    await audit('success')
    expect(issues[0]?.state).toBe('closed')
  })

  it.each(['failing', 'recovered'])(
    'reopens a manually closed %s issue instead of creating another',
    async (state) => {
      const { issues, comments, audit } = createRepository()
      await audit('failure')
      if (state === 'recovered') {
        await audit('success')
      }
      Object.assign(issues[0] ?? {}, { state: 'closed' })
      const before = comments.length
      await audit('failure')
      expect(issues).toHaveLength(1)
      expect(issues[0]?.state).toBe('open')
      expect(comments).toHaveLength(before + 1)
    },
  )

  it('does nothing when the audit passes and nothing is tracked', async () => {
    const { issues, comments, github, audit } = createRepository()
    await audit('success')
    expect(issues).toEqual([])
    expect(comments).toEqual([])
    expect(github.rest.issues.update).not.toHaveBeenCalled()
  })

  it('ignores lookalike issues from other authors and bot pull requests', async () => {
    const body = '<!-- tabbin:security-audit-tracking -->'
    const lookalike: Issue = {
      number: 1,
      title: 'lookalike',
      body,
      state: 'open',
      user: { login: 'someone' },
    }
    const pull: Issue = {
      ...lookalike,
      number: 2,
      user: { login: 'github-actions[bot]' },
      pull_request: {},
    }
    const { issues, github, audit } = createRepository([lookalike, pull])
    await audit('failure')
    expect(issues).toHaveLength(3)
    expect(github.rest.issues.update).not.toHaveBeenCalled()
    expect(github.paginate).toHaveBeenCalledWith(
      github.rest.issues.listForRepo,
      expect.objectContaining({ state: 'all', creator: 'github-actions[bot]' }),
    )
  })

  it('surfaces a rejected write instead of hiding the lost notification', async () => {
    const { github, audit } = createRepository()
    github.rest.issues.create.mockRejectedValue(new Error('denied'))
    await expect(audit('failure')).rejects.toThrow('denied')
  })
})

describe('tracking job isolation', () => {
  it('grants only issue writes to a job that never runs repository code', () => {
    expect(job.needs).toBe('audit')
    expect(job.permissions).toEqual({ issues: 'write' })
    expect(job.steps).toHaveLength(1)
    expect(job.steps[0].uses).toMatch(/^actions\/github-script@[0-9a-f]{40}$/)
    expect(job.steps[0].env).toEqual({
      AUDIT_RESULT: `\${{ needs.audit.result }}`,
    })
  })

  it.each([
    ['schedule', 'refs/heads/develop', false, true],
    ['workflow_dispatch', 'refs/heads/develop', false, true],
    ['workflow_dispatch', 'refs/heads/feature', false, false],
    ['pull_request', 'refs/pull/1/merge', false, false],
    ['schedule', 'refs/heads/develop', true, false],
  ])(
    'for %s on %s (workflow cancelled: %s) runs: %s',
    (event_name, ref, isCancelled, expected) => {
      expect(
        runInNewContext(job.if.replace(/^\$\{\{\s*|\s*\}\}$/gu, ''), {
          github: { event_name, ref },
          cancelled: () => isCancelled,
        }),
      ).toBe(expected)
    },
  )
})
