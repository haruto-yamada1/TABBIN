import { describe, expect, it, vi } from 'vitest'

import { publishTask } from './tabbin-pr'

const sha = '1'.repeat(40)
const branch = 'deepseek/issue-1178'
const repo = 'github.com/haruto-yamada1/TABBIN'
const origin = `https://${repo}.git`
const ref = `refs/heads/${branch}`
const url = 'https://github.com/haruto-yamada1/TABBIN/pull/1241'
const draft = `# 配色を追加\n<!-- head: ${sha} -->\n\n## 検証\n\n本文は $(echo test) と \`bun run test\` を含む。\n`

const commands = {
  'git rev-parse --show-prefix': '',
  'git branch --show-current': branch,
  'git rev-parse HEAD': sha,
  'git remote get-url --all origin': origin,
  'git remote get-url --push --all origin': origin,
  'git status --porcelain --untracked-files=all': '',
  'git ls-files -- .tabbin-pr.md': '',
  'git rev-list --count origin/develop..HEAD': '1',
  [`git ls-remote --refs origin ${ref}`]: `${sha}\t${ref}`,
}
const fixture = (overrides: Record<string, string> = {}, prs: unknown = []) => {
  const responses: Record<string, string> = { ...commands, ...overrides }
  return vi.fn((tool: string, args: string[], _input?: string) => {
    const command = [tool, ...args].join(' ')
    if (command in responses) {
      return responses[command] ?? ''
    }
    if (command.startsWith('gh pr list ')) {
      return JSON.stringify(prs)
    }
    if (command.startsWith('gh pr create ')) {
      return url
    }
    if (
      command.startsWith('git push ') ||
      command.startsWith('git branch --set-upstream-to=')
    ) {
      return ''
    }
    throw new Error(`Unexpected command ${command}`)
  })
}
const existing = {
  headRefName: branch,
  headRefOid: sha,
  baseRefName: 'develop',
  state: 'OPEN',
  isDraft: false,
  isCrossRepository: false,
  url,
}

describe('TABBIN の作業ブランチ公開', () => {
  it('同一ブランチの検査済み HEAD のみを通常 push し、同期を確認する', () => {
    const run = fixture()
    publishTask(['push'], run, () => draft)
    expect(run).toHaveBeenCalledWith('git', [
      'push',
      '--no-follow-tags',
      '--recurse-submodules=no',
      'origin',
      `${sha}:${ref}`,
    ])
    expect(run).toHaveBeenCalledWith('git', [
      'ls-remote',
      '--refs',
      'origin',
      ref,
    ])
    expect(run).toHaveBeenCalledWith('git', [
      'branch',
      `--set-upstream-to=origin/${branch}`,
      branch,
    ])
    expect(run.mock.calls.some(([tool]) => tool === 'gh')).toBe(false)
  })

  it('本文はシェルを通さず標準入力で渡し、develop 向けに Open PR を作る', () => {
    const run = fixture()
    expect(publishTask(['create'], run, () => draft)).toBe(url)
    expect(run).toHaveBeenCalledWith(
      'gh',
      [
        'pr',
        'create',
        '--repo',
        repo,
        '--base',
        'develop',
        '--head',
        branch,
        '--title',
        '配色を追加',
        '--body-file',
        '-',
      ],
      draft.split('\n').slice(2).join('\n').trim(),
    )
    expect(run.mock.calls.some(([, args]) => args[0] === 'push')).toBe(false)
  })

  it('同じ PR は再作成しない', () => {
    const run = fixture({}, [existing])
    expect(publishTask(['create'], run, () => draft)).toBe(url)
    expect(run.mock.calls.some(([, args]) => args[1] === 'create')).toBe(false)
  })

  it.each([
    { state: 'CLOSED' },
    { state: 'MERGED' },
    { isDraft: true },
    { isCrossRepository: true },
    { baseRefName: 'main' },
    { headRefName: 'other' },
    { headRefOid: 'mismatch' },
  ])('別の PR や終了済み PR では止まる %j', (change) => {
    const run = fixture({}, [{ ...existing, ...change }])
    expect(() => publishTask(['create'], run, () => draft)).toThrow('既存')
    expect(run.mock.calls.some(([, args]) => args[1] === 'create')).toBe(false)
  })

  it.each([
    '',
    'main',
    'develop',
    'master',
    'release',
    'release/v1',
    '--force',
    'abc:main',
    'head;push',
  ])('保護対象や不正なブランチを拒否する %j', (name) => {
    const run = fixture({ 'git branch --show-current': name })
    for (const operation of ['push', 'create']) {
      expect(() => publishTask([operation], run, () => draft)).toThrow(
        'ブランチ',
      )
    }
    expect(
      run.mock.calls.some(([, args]) => args[0] === 'push' || args[0] === 'pr'),
    ).toBe(false)
  })

  it.each([
    { 'git remote get-url --all origin': 'https://example.com/fork.git' },
    {
      'git remote get-url --push --all origin': `${origin}\nhttps://example.com/other`,
    },
    { 'git status --porcelain --untracked-files=all': ' M src/changed.ts' },
    { 'git ls-files -- .tabbin-pr.md': '.tabbin-pr.md' },
    { 'git rev-list --count origin/develop..HEAD': '0' },
    { 'git rev-parse --show-prefix': 'nested/' },
  ])('範囲外の公開を止める %j', (change) => {
    const run = fixture(change)
    expect(() => publishTask(['push'], run, () => draft)).toThrow(
      /公開|リポジトリ/,
    )
    expect(
      run.mock.calls.some(([, args]) => args[0] === 'push' || args[0] === 'pr'),
    ).toBe(false)
  })

  it.each([
    ['push', '--force'],
    ['create', '--base', 'main'],
    ['merge'],
    ['release'],
    [],
  ])('余分な引数や未定義の操作を拒否する %s', (...args) => {
    expect(() => publishTask(args, fixture(), () => draft)).toThrow('使い方')
  })

  it('origin と HEAD が違うときは PR を作成しない', () => {
    const run = fixture({ [`git ls-remote --refs origin ${ref}`]: '' })
    expect(() => publishTask(['create'], run, () => draft)).toThrow('同期')
    expect(run.mock.calls.some(([tool]) => tool === 'gh')).toBe(false)
  })

  it.each([
    '',
    draft.replace(sha, '2'.repeat(40)),
    `# 題名\n<!-- head: ${sha} -->\n`,
  ])('本文なしや別の HEAD 用の下書きは使わない %#', (text) => {
    expect(() => publishTask(['create'], fixture(), () => text)).toThrow(
      '下書き',
    )
  })
})
