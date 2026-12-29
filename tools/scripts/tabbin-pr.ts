import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'

import { z } from 'zod'

const repository = 'github.com/haruto-yamada1/TABBIN'
const draftPath = '.tabbin-pr.md'
const remotes = new Set([
  `https://${repository}`,
  `https://${repository}.git`,
  'git@github.com:haruto-yamada1/TABBIN.git',
  `ssh://git@${repository}.git`,
])
const pullRequests = z.array(
  z.object({
    state: z.string(),
    isDraft: z.boolean(),
    isCrossRepository: z.boolean(),
    headRefName: z.string(),
    headRefOid: z.string(),
    baseRefName: z.string(),
    url: z.url(),
  }),
)

type Run = (tool: 'git' | 'gh', args: string[], input?: string) => string

const execute: Run = (tool, args, input) =>
  execFileSync(tool, args, {
    encoding: 'utf8',
    input,
    env: { ...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' },
  }).trimEnd()

// 本文は専用の未追跡ファイルからだけ読み、GitHub CLI の標準入力へ渡す。
const readDraft = () => {
  const file = lstatSync(draftPath)
  if (!file.isFile() || file.nlink !== 1 || file.size > 256 * 1024) {
    throw new Error('PR 下書きは通常のローカルファイルに限定します。')
  }
  return readFileSync(draftPath, 'utf8')
}

const createPullRequest = (
  run: Run,
  branch: string,
  sha: string,
  draft: () => string,
) => {
  const previous = pullRequests.parse(
    JSON.parse(
      run('gh', [
        'pr',
        'list',
        '--repo',
        repository,
        '--state',
        'all',
        '--head',
        branch,
        '--json',
        'state,isDraft,isCrossRepository,headRefName,headRefOid,baseRefName,url',
      ]),
    ),
  )
  if (previous.length > 0) {
    const [pr] = previous
    if (
      previous.length !== 1 ||
      !pr ||
      pr.isCrossRepository ||
      pr.headRefName !== branch ||
      pr.baseRefName !== 'develop' ||
      pr.isDraft ||
      pr.state !== 'OPEN' ||
      pr.headRefOid !== sha
    ) {
      throw new Error('既存の PR の状態または対象が一致しません。')
    }
    return pr.url
  }
  const [heading, head, ...lines] = draft().split(/\r?\n/)
  const title = heading?.startsWith('# ') ? heading.slice(2).trim() : ''
  const body = lines.join('\n').trim()
  if (!title || !body || head !== `<!-- head: ${sha} -->`) {
    throw new Error(
      '現在の HEAD に対応する題名と本文を含む PR 下書きが必要です。',
    )
  }
  return run(
    'gh',
    [
      'pr',
      'create',
      '--repo',
      repository,
      '--base',
      'develop',
      '--head',
      branch,
      '--title',
      title,
      '--body-file',
      '-',
    ],
    body,
  )
}

const checkWorktree = (git: (...args: string[]) => string) => {
  const branch = git('branch', '--show-current')
  if (
    !/^[a-zA-Z0-9_][a-zA-Z0-9_./-]*$/.test(branch) ||
    /^(?:main|master|develop|release)(?:\/|$)/i.test(branch)
  ) {
    throw new Error('専用の作業ブランチが必要です。')
  }
  if (
    git('rev-parse', '--show-prefix') ||
    !remotes.has(git('remote', 'get-url', '--all', 'origin')) ||
    !remotes.has(git('remote', 'get-url', '--push', '--all', 'origin'))
  ) {
    throw new Error('TABBIN のリポジトリルートと origin を確認してください。')
  }
  const sha = git('rev-parse', 'HEAD')
  if (
    !/^[a-f0-9]{40}$/.test(sha) ||
    git('status', '--porcelain', '--untracked-files=all') ||
    git('ls-files', '--', draftPath) ||
    !(Number(git('rev-list', '--count', 'origin/develop..HEAD')) > 0)
  ) {
    throw new Error(
      '公開前に未保存の差分・追跡済み下書き・対象 commit を確認してください。',
    )
  }
  return { branch, sha }
}

/**
 * TABBIN の現在の作業ブランチだけを通常 push し、別操作で Open PR を作成する。
 * @example publishTask(['push'])
 * @example publishTask(['create'])
 */
export const publishTask = (
  args: string[],
  run: Run = execute,
  draft = readDraft,
): string => {
  const [action] = args
  if (args.length !== 1 || (action !== 'push' && action !== 'create')) {
    throw new Error('使い方 bun tools/scripts/tabbin-pr.ts push|create')
  }
  const git = (...params: string[]) => run('git', params)
  const { branch, sha } = checkWorktree(git)

  // 送信元を検査時点の SHA に固定し、追加の ref やタグは送らない。
  const ref = `refs/heads/${branch}`
  if (action === 'push') {
    git(
      'push',
      '--no-follow-tags',
      '--recurse-submodules=no',
      'origin',
      `${sha}:${ref}`,
    )
  }
  if (
    git('ls-remote', '--refs', 'origin', ref) !== `${sha}\t${ref}` ||
    git('rev-parse', 'HEAD') !== sha ||
    git('branch', '--show-current') !== branch
  ) {
    throw new Error('現在のブランチと origin の同期を確認できません。')
  }
  if (action === 'push') {
    git('branch', `--set-upstream-to=origin/${branch}`, branch)
    return `${branch} ${sha}`
  }
  return createPullRequest(run, branch, sha, draft)
}

if (import.meta.main) {
  console.log(publishTask(process.argv.slice(2)))
}
