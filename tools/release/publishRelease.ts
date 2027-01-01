import { appendFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord, readRecord, readString } from './githubRelease'
import type { JsonObject } from './githubRelease'
import { bundleDigest, readBundle, releaseTarget } from './releaseFiles'
import type { ReleaseFile, Target } from './releaseFiles'

// 書込み job では外部パッケージを導入せず、通信先も固定する。
type Api = (path: string, body?: Buffer) => Promise<unknown>
const github: Api = async (path, body) => {
  const token = readString(process.env.GITHUB_TOKEN, /^\S+$/u, 'GITHUB_TOKEN')
  const host = body ? 'uploads.github.com' : 'api.github.com'
  const response = await fetch(
    `https://${host}/repos/haruto-yamada1/TABBIN/${path}`,
    {
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': path.endsWith('.zip')
          ? 'application/zip'
          : 'application/json',
      },
      ...(body ? { method: 'POST', body: new Uint8Array(body) } : {}),
      signal: AbortSignal.timeout(120_000),
    },
  )
  if (!body && response.status === 404) {
    return undefined
  }
  if (!response.ok) {
    throw new Error(`GitHub API が失敗しました (HTTP ${response.status})。`)
  }
  return response.json()
}

const list = (value: unknown): JsonObject[] => {
  if (!Array.isArray(value) || !value.every(isRecord) || value.length >= 100) {
    throw new Error('GitHub の一覧を確定できません。')
  }
  return value
}

export const pendingCommit = async (
  api: Api,
  dispatch: string,
  expectedVersion?: string,
): Promise<string | undefined> => {
  const issues = list(
    await api(
      'issues?state=closed&labels=autorelease%3A%20pending&per_page=100',
    ),
  )
  const merged = issues.filter(
    (issue) => isRecord(issue.pull_request) && issue.pull_request.merged_at,
  )
  if (!merged.length) {
    return undefined
  }
  const [issue] = merged
  if (merged.length !== 1 || !Number.isSafeInteger(issue?.number)) {
    throw new Error('マージ済みの Release PR を1件に絞れません。')
  }
  const pr = readRecord(
    await api(`pulls/${String(issue?.number)}`),
    'Release PR',
  )
  const head = readRecord(pr.head, 'head')
  if (
    pr.merged !== true ||
    readRecord(pr.base, 'base').ref !== 'develop' ||
    readRecord(head.repo, 'repository').full_name !== 'haruto-yamada1/TABBIN' ||
    (head.ref !== 'release-please--branches--develop' &&
      head.ref !== 'release-please--branches--develop--components--tabbin')
  ) {
    throw new Error('対象が develop の Release PR ではありません。')
  }
  // 単一パッケージの Release Please は PR 題名からタグの版を取る。
  if (
    expectedVersion &&
    pr.title !== `chore(develop): release ${expectedVersion}`
  ) {
    throw new Error('Release PR の版が package.json と一致しません。')
  }
  const sha = readString(pr.merge_commit_sha, /^[a-f0-9]{40}$/u, 'merge commit')
  const comparison = readRecord(
    await api(`compare/${sha}...${dispatch}`),
    'develop',
  )
  if (comparison.status !== 'ahead' && comparison.status !== 'identical') {
    throw new Error('Release PR が実行元の develop に含まれません。')
  }
  return sha
}

const releaseId = async (
  api: Api,
  { sha, version }: Target,
): Promise<number | undefined> => {
  const ref = await api(`git/ref/tags/${version}`)
  const release = await api(`releases/tags/${version}`)
  if (ref === undefined && release === undefined) {
    return undefined
  }
  const tag = await api(`commits/refs%2Ftags%2F${version}`)
  if (!isRecord(ref) || !isRecord(tag) || tag.sha !== sha) {
    throw new Error('tag の commit が検証対象と一致しません。')
  }
  const data = readRecord(release, 'GitHub Release')
  if (
    data.tag_name !== version ||
    data.draft !== false ||
    data.prerelease !== false ||
    typeof data.id !== 'number' ||
    !Number.isSafeInteger(data.id)
  ) {
    throw new Error('公開済みの正式な GitHub Release を特定できません。')
  }
  return data.id
}

export const checkTarget = async (
  api: Api,
  target: Target,
  dispatch: string,
): Promise<boolean> => {
  // タグ作成後に失敗した場合は、別の pending PR を公開せず添付だけを再開する。
  if ((await releaseId(api, target)) !== undefined) {
    return false
  }
  if ((await pendingCommit(api, dispatch, target.version)) !== target.sha) {
    throw new Error('検証後に Release PR が変わりました。')
  }
  return true
}

const checkAsset = (asset: JsonObject, file: ReleaseFile) => {
  if (
    asset.name !== file.name ||
    asset.state !== 'uploaded' ||
    asset.digest !== `sha256:${file.sha256}`
  ) {
    throw new Error(
      `${file.name} の状態または SHA-256 が不一致です。上書きせず調査してください。`,
    )
  }
}

const missingAssets = async (api: Api, id: number, files: ReleaseFile[]) => {
  const missing = new Map(files.map((file) => [file.name, file]))
  for (const asset of list(await api(`releases/${id}/assets?per_page=100`))) {
    const file = typeof asset.name === 'string' && missing.get(asset.name)
    if (!file) {
      throw new Error('重複または想定外の asset があります。')
    }
    checkAsset(asset, file)
    missing.delete(file.name)
  }
  return [...missing.values()]
}

export const attachAssets = async (
  api: Api,
  target: Target,
  files: ReleaseFile[],
) => {
  const id = await releaseId(api, target)
  if (id === undefined) {
    throw new Error('GitHub Release がありません。')
  }
  // 全件の競合検査を先に済ませ、最初のエラーで書込みを中断する。
  for (const file of await missingAssets(api, id, files)) {
    // eslint-disable-next-line eslint/no-await-in-loop -- 途中失敗後は次の asset を送らない
    const result = await api(
      `releases/${id}/assets?name=${file.name}`,
      file.bytes,
    )
    checkAsset(readRecord(result, 'upload'), file)
  }
  if (
    (await releaseId(api, target)) !== id ||
    (await missingAssets(api, id, files)).length
  ) {
    throw new Error('添付後の Release 照合に失敗しました。')
  }
}

const output = (name: string, value: string) => {
  appendFileSync(
    readString(process.env.GITHUB_OUTPUT, /^.+$/u, 'GITHUB_OUTPUT'),
    `${name}=${value}\n`,
  )
}

export const verifyActionOutput = (
  target: Target,
  env: Record<string, string | undefined>,
) => {
  if (env.CREATE_RELEASE === 'false') {
    return
  }
  if (
    env.CREATE_RELEASE !== 'true' ||
    env.RELEASE_CREATED !== 'true' ||
    env.TAG_NAME !== target.version ||
    env.TAG_SHA !== target.sha
  ) {
    throw new Error('Release Please の出力が検証対象と一致しません。')
  }
}

const main = async () => {
  const mode = process.argv[2]
  const dispatch = readString(
    process.env.GITHUB_SHA,
    /^[a-f0-9]{40}$/u,
    'dispatch',
  )
  if (mode === 'candidate') {
    const sha = await pendingCommit(github, dispatch)
    if (sha) {
      output('sha', sha)
    } else {
      console.log('マージ済みで未公開の Release PR はありません。')
    }
    return
  }
  const target = releaseTarget(process.env.RELEASE_SHA)
  const directory = join(
    readString(process.env.RUNNER_TEMP, /^.+$/u, 'RUNNER_TEMP'),
    'verified-release',
  )
  const files = readBundle(directory, target.version)
  if (bundleDigest(files) !== process.env.EXPECTED_DIGEST) {
    throw new Error('build job の SHA-256 と一致しません。')
  }
  if (mode === 'check') {
    output('create', String(await checkTarget(github, target, dispatch)))
    return
  }
  if (mode !== 'attach') {
    throw new Error('不明な操作です。')
  }
  verifyActionOutput(target, process.env)
  await attachAssets(github, target, files)
  const summary = readString(
    process.env.GITHUB_STEP_SUMMARY,
    /^.+$/u,
    'summary',
  )
  appendFileSync(
    summary,
    `## GitHub Release ${target.version} (${target.sha})\n\n`,
  )
  for (const file of files) {
    appendFileSync(summary, `- ${file.name} SHA-256 ${file.sha256}\n`)
  }
}
if (import.meta.main) {
  await main()
}
