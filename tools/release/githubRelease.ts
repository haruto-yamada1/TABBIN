import { createHash } from 'node:crypto'

// 資格情報を扱う job で依存パッケージを導入しないため、
// このファイルは Bun / Node の標準機能だけに依存する。

export type JsonObject = Record<string, unknown>

/** 通信・時刻・ZIP 読取りの差し替え口。テストでは実通信をしない。 */
export type Runtime = {
  readonly fetchImpl: (url: string, init: RequestInit) => Promise<Response>
  readonly now: () => number
  readonly readZipManifest: (zip: Uint8Array) => unknown
  readonly sleep: (milliseconds: number) => Promise<void>
}

export type VerifiedRelease = {
  readonly commit: string
  readonly releaseUrl: string
  readonly sha256: string
  readonly version: string
  readonly zip: Uint8Array
}

const GITHUB_API = 'https://api.github.com'

const VERSION_PATTERN = /^\d+\.\d+\.\d+$/u
export const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const COMMIT_PATTERN = /^[a-f0-9]{40}$/u
const REPOSITORY_PATTERN = /^[\w.-]+\/[\w.-]+$/u
export const EXTENSION_ID_PATTERN = /^[a-p]{32}$/u

const GET_ATTEMPTS = 4
const MAX_RETRY_DELAY_MS = 60_000
const GET_TIMEOUT_MS = 60_000

export const isRecord = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const parseJson = (text: string): unknown => JSON.parse(text)

export const readRecord = (value: unknown, label: string): JsonObject => {
  if (!isRecord(value)) {
    throw new TypeError(`${label} の形式が不正です。`)
  }
  return value
}

export const readString = (
  value: unknown,
  pattern: RegExp,
  label: string,
): string => {
  if (typeof value !== 'string' || !pattern.test(value)) {
    throw new TypeError(`${label} が未設定、または形式が不正です。`)
  }
  return value
}

export const readRecords = (value: unknown): JsonObject[] =>
  Array.isArray(value) ? value.filter(isRecord) : []

const computeSha256 = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex')

/**
 * 3桁区切りの version を数値として比較する。
 *
 * @example
 * compareVersions('2.0.10', '2.0.9') // 正の数
 */
export const compareVersions = (left: string, right: string): number => {
  const leftParts = left.split('.').map(Number)
  const rightParts = right.split('.').map(Number)
  const length = Math.max(leftParts.length, rightParts.length)
  for (let index = 0; index < length; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0)
    if (difference !== 0) {
      return difference
    }
  }
  return 0
}

const readRetryDelay = (response: Response, attempt: number): number => {
  const seconds = Number(response.headers.get('retry-after') ?? Number.NaN)
  return Number.isFinite(seconds) && seconds >= 0
    ? seconds * 1000
    : 1000 * 2 ** attempt
}

const isTransient = (status: number): boolean => status === 429 || status >= 500

/** GET は副作用がないため、一時的な失敗だけを上限付きで再試行する。 */
export const getWithRetry = async (
  runtime: Runtime,
  url: string,
  init: RequestInit,
  label: string,
): Promise<Response> => {
  for (let attempt = 0; ; attempt += 1) {
    const isLast = attempt === GET_ATTEMPTS - 1
    let delay = 1000 * 2 ** attempt
    try {
      // eslint-disable-next-line eslint/no-await-in-loop -- 前の応答を見てから再試行する
      const response = await runtime.fetchImpl(url, {
        ...init,
        method: 'GET',
        signal: AbortSignal.timeout(GET_TIMEOUT_MS),
      })
      if (!isTransient(response.status)) {
        return response
      }
      delay = readRetryDelay(response, attempt)
      if (isLast || delay > MAX_RETRY_DELAY_MS) {
        return response
      }
    } catch (error) {
      if (isLast) {
        throw new Error(`${label} に接続できませんでした。`, { cause: error })
      }
    }
    // eslint-disable-next-line eslint/no-await-in-loop -- 次の確認まで順番に待つ
    await runtime.sleep(delay)
  }
}

const createGitHubReader = (
  runtime: Runtime,
  repository: string,
  token: string,
) => {
  const request = async (
    resource: string,
    accept: string,
    label: string,
  ): Promise<Response> =>
    getWithRetry(
      runtime,
      `${GITHUB_API}/repos/${repository}/${resource}`,
      {
        headers: {
          Accept: accept,
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
        },
      },
      label,
    )
  const readOptionalJson = async (
    resource: string,
    label: string,
  ): Promise<JsonObject | undefined> => {
    const response = await request(
      resource,
      'application/vnd.github+json',
      label,
    )
    if (response.status === 404) {
      return undefined
    }
    if (!response.ok) {
      throw new Error(`${label} を取得できません (HTTP ${response.status})。`)
    }
    return readRecord(await response.json(), label)
  }
  const readJson = async (
    resource: string,
    label: string,
  ): Promise<JsonObject> => {
    const value = await readOptionalJson(resource, label)
    if (value === undefined) {
      throw new Error(`${label} が見つかりません。`)
    }
    return value
  }
  const readAsset = async (
    asset: JsonObject,
    label: string,
  ): Promise<Uint8Array> => {
    if (!Number.isSafeInteger(asset.id)) {
      throw new TypeError(`${label} の ID が不正です。`)
    }
    const response = await request(
      `releases/assets/${String(asset.id)}`,
      'application/octet-stream',
      label,
    )
    if (!response.ok) {
      throw new Error(`${label} を取得できません (HTTP ${response.status})。`)
    }
    const bytes = new Uint8Array(await response.arrayBuffer())
    // digest は GitHub が登録時に計算した値。古い asset では null になる。
    if (
      typeof asset.digest === 'string' &&
      asset.digest !== `sha256:${computeSha256(bytes)}`
    ) {
      throw new Error(`${label} が GitHub の digest と一致しません。`)
    }
    return bytes
  }
  return { readAsset, readJson, readOptionalJson }
}

const findSingleAsset = (assets: JsonObject[], name: string): JsonObject => {
  const matches = assets.filter((asset) => asset.name === name)
  const [asset] = matches
  if (asset === undefined || matches.length !== 1) {
    throw new Error(`Release には ${name} がちょうど1個必要です。`)
  }
  return asset
}

type GitHubReader = ReturnType<typeof createGitHubReader>

const resolveReleaseCommit = async (
  github: GitHubReader,
  version: string,
): Promise<string> => {
  // refs/tags を明示し、同名ブランチを tag と取り違えないようにする。
  const tagCommit = await github.readJson(
    `commits/refs%2Ftags%2F${version}`,
    'tag の commit',
  )
  const commit = readString(tagCommit.sha, COMMIT_PATTERN, 'tag の commit')
  let isReachable = false
  for (const branch of ['develop', 'main']) {
    // eslint-disable-next-line eslint/no-await-in-loop -- 到達できた時点で確認を終える
    const comparison = await github.readOptionalJson(
      `compare/${commit}...${branch}`,
      `${branch} との比較`,
    )
    if (comparison?.status === 'ahead' || comparison?.status === 'identical') {
      isReachable = true
      break
    }
  }
  if (!isReachable) {
    throw new Error('tag の commit が develop / main に含まれていません。')
  }
  return commit
}

const readRecordedSha256 = (
  metadata: JsonObject,
  expected: {
    readonly commit: string
    readonly version: string
    readonly zipName: string
  },
): string => {
  const { commit, version, zipName } = expected
  if (metadata.gitSha !== commit) {
    throw new Error('metadata の gitSha が tag の commit と一致しません。')
  }
  if (metadata.appVersion !== version) {
    throw new Error('metadata の appVersion が tag と一致しません。')
  }
  const chromeArtifacts = readRecords(metadata.artifacts).filter(
    (artifact) => artifact.browser === 'chrome',
  )
  const [chromeArtifact] = chromeArtifacts
  if (
    chromeArtifact === undefined ||
    chromeArtifacts.length !== 1 ||
    chromeArtifact.fileName !== zipName
  ) {
    throw new Error('metadata の Chrome artifact が不正です。')
  }
  return readString(
    chromeArtifact.sha256,
    SHA256_PATTERN,
    'metadata の SHA-256',
  )
}

/**
 * GitHub Release の ZIP を、tag・commit・metadata・manifest と照合して返す。
 * 一つでも一致しなければ例外にし、別の成果物へは切り替えない。
 *
 * @example
 * await verifyRelease(runtime, {
 *   repository: 'owner/repo', tag: '2.1.0', githubToken: token,
 * })
 */
export const verifyRelease = async (
  runtime: Runtime,
  input: {
    readonly expectedSha256?: string | undefined
    readonly githubToken: string
    readonly repository: string
    readonly tag: string
  },
): Promise<VerifiedRelease> => {
  const version = readString(input.tag, VERSION_PATTERN, 'tag')
  const repository = readString(
    input.repository,
    REPOSITORY_PATTERN,
    'repository',
  )
  const github = createGitHubReader(runtime, repository, input.githubToken)

  const release = await github.readJson(
    `releases/tags/${version}`,
    'GitHub Release',
  )
  if (
    release.tag_name !== version ||
    release.draft !== false ||
    release.prerelease !== false
  ) {
    throw new Error('公開済みの正式な GitHub Release ではありません。')
  }
  const assets = readRecords(release.assets)
  const zipName = `tabbin-${version}-chrome.zip`
  const metadataName = `tabbin-${version}-build-metadata.json`
  const zipAsset = findSingleAsset(assets, zipName)
  const metadataAsset = findSingleAsset(assets, metadataName)

  const commit = await resolveReleaseCommit(github, version)
  const metadata = readRecord(
    parseJson(
      new TextDecoder().decode(
        await github.readAsset(metadataAsset, metadataName),
      ),
    ),
    metadataName,
  )
  const recordedSha256 = readRecordedSha256(metadata, {
    commit,
    version,
    zipName,
  })

  const zip = await github.readAsset(zipAsset, zipName)
  const sha256 = computeSha256(zip)
  if (sha256 !== recordedSha256) {
    throw new Error('ZIP の SHA-256 が metadata と一致しません。')
  }
  // 承認待ちの間に asset が差し替えられた場合をここで検出する。
  if (input.expectedSha256 !== undefined && sha256 !== input.expectedSha256) {
    throw new Error('ZIP の SHA-256 が承認前に照合した値と一致しません。')
  }
  const manifest = readRecord(runtime.readZipManifest(zip), 'manifest.json')
  if (manifest.version !== version) {
    throw new Error('ZIP の manifest version が tag と一致しません。')
  }

  return {
    commit,
    releaseUrl: `https://github.com/${repository}/releases/tag/${version}`,
    sha256,
    version,
    zip,
  }
}

const allowsOnlyDevelop = async (
  github: GitHubReader,
  environment: string,
): Promise<boolean> => {
  const response = await github.readJson(
    `environments/${environment}/deployment-branch-policies`,
    `GitHub Environment ${environment} のブランチ制限`,
  )
  const [policy] = readRecords(response.branch_policies)
  return (
    response.total_count === 1 &&
    policy?.name === 'develop' &&
    // 公式資料の応答例には type がない場合があるため、tag だけを除外する。
    policy.type !== 'tag'
  )
}

/**
 * 承認者があり、deployment を develop だけに制限した環境だけを許可する。
 * GitHub は存在しない環境を保護なしで自動作成するため、使用前に確認する。
 *
 * @example
 * await assertProtectedEnvironments(runtime, {
 *   repository: 'owner/repo', githubToken: token,
 *   environments: ['chrome-web-store-upload'],
 * })
 */
export const assertProtectedEnvironments = async (
  runtime: Runtime,
  input: {
    readonly environments: readonly string[]
    readonly githubToken: string
    readonly repository: string
  },
): Promise<void> => {
  const github = createGitHubReader(
    runtime,
    readString(input.repository, REPOSITORY_PATTERN, 'repository'),
    input.githubToken,
  )
  for (const name of input.environments) {
    // eslint-disable-next-line eslint/no-await-in-loop -- 最初の設定不備で停止する
    const environment = await github.readJson(
      `environments/${name}`,
      `GitHub Environment ${name}`,
    )
    const hasReviewer = readRecords(environment.protection_rules).some(
      (rule) =>
        rule.type === 'required_reviewers' &&
        readRecords(rule.reviewers).length > 0,
    )
    const policy = environment.deployment_branch_policy
    // 「保護ブランチのみ」は保護ブランチがないと全ブランチを許すため使わない。
    const hasDevelopOnly =
      isRecord(policy) &&
      policy.custom_branch_policies === true &&
      // eslint-disable-next-line eslint/no-await-in-loop -- 最初の設定不備で停止する
      (await allowsOnlyDevelop(github, name))
    if (!hasReviewer || !hasDevelopOnly) {
      throw new Error(
        `GitHub Environment ${name} に承認者を登録し、deployment を develop だけに制限してください。`,
      )
    }
  }
}
