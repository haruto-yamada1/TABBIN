import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { JsonObject, Runtime, VerifiedRelease } from './githubRelease'
import {
  assertProtectedEnvironments,
  compareVersions,
  EXTENSION_ID_PATTERN,
  getWithRetry,
  isRecord,
  parseJson,
  readRecord,
  readRecords,
  readString,
  SHA256_PATTERN,
  verifyRelease,
} from './githubRelease'

// 資格情報を扱う job で依存パッケージを導入しないため、
// このファイルは Bun / Node の標準機能だけに依存する。

export type StoreTarget = {
  readonly extensionId: string
  readonly publisherId: string
  readonly token: string
}

export type StoreRevision = {
  readonly state: string
  readonly version: string | undefined
}

export type StoreStatus = {
  readonly published: StoreRevision | undefined
  readonly submitted: StoreRevision | undefined
  readonly takenDown: boolean
  readonly uploadState: string | undefined
  readonly warned: boolean
}

const STORE_API = 'https://chromewebstore.googleapis.com'
const DASHBOARD_URL = 'https://chrome.google.com/webstore/devconsole'
const UPLOAD_ENVIRONMENT = 'chrome-web-store-upload'
const PUBLISH_ENVIRONMENT = 'chrome-web-store-publish'
const PUBLISHER_ID_PATTERN = /^[\w-]{1,128}$/u
const API_CONSTANT_PATTERN = /^[A-Z][A-Z_]{0,63}$/u
const POST_TIMEOUT_MS = 300_000
const POLL_INTERVAL_MS = 10_000
const UPLOAD_POLL_LIMIT_MS = 600_000
const SUBMIT_POLL_LIMIT_MS = 120_000
/** 審査待ち、または承認済みで公開待ちの提出があることを表す状態。 */
const ACTIVE_SUBMISSION_STATES = new Set(['PENDING_REVIEW', 'STAGED'])

/** POST が受理されたか判別できない失敗。再送せず状態確認に回す。 */
class UnknownOutcomeError extends Error {
  override readonly name = 'UnknownOutcomeError'
}

const readApiConstant = (value: unknown): string | undefined => {
  if (value === undefined || value === null) {
    return undefined
  }
  return typeof value === 'string' && API_CONSTANT_PATTERN.test(value)
    ? value
    : 'UNKNOWN'
}

const readRevision = (value: unknown): StoreRevision | undefined => {
  if (!isRecord(value)) {
    return undefined
  }
  const versions = readRecords(value.distributionChannels)
    .map((channel) => channel.crxVersion)
    .filter(
      (version): version is string =>
        typeof version === 'string' && /^\d+(?:\.\d+){0,3}$/u.test(version),
    )
    .toSorted(compareVersions)
  return {
    state: readApiConstant(value.state) ?? 'UNKNOWN',
    version: versions.at(-1),
  }
}

const describeStoreFailure = async (
  response: Response,
  operation: string,
): Promise<string> => {
  if (response.status === 401 || response.status === 403) {
    return `${operation} の権限がありません (HTTP ${response.status})。サービスアカウントの登録、Publisher ID、API の有効化を確認してください。`
  }
  // 応答の本文は外部入力なので、定数形式のコードだけを表示する。
  const body: unknown = await response.json().catch(() => undefined)
  const error = isRecord(body) && isRecord(body.error) ? body.error : {}
  const code = readApiConstant(error.status) ?? 'UNKNOWN'
  return `${operation} が拒否されました (HTTP ${response.status}, ${code})。${DASHBOARD_URL} で状態を確認してください。`
}

const createStoreClient = (runtime: Runtime, target: StoreTarget) => {
  const publisherId = readString(
    target.publisherId,
    PUBLISHER_ID_PATTERN,
    'CWS_PUBLISHER_ID',
  )
  const extensionId = readString(
    target.extensionId,
    EXTENSION_ID_PATTERN,
    '拡張 ID',
  )
  const item = `v2/publishers/${publisherId}/items/${extensionId}`
  const authorization = `Bearer ${readString(target.token, /^\S+$/u, 'CWS_ACCESS_TOKEN')}`

  const fetchStatus = async (): Promise<StoreStatus> => {
    const response = await getWithRetry(
      runtime,
      `${STORE_API}/${item}:fetchStatus`,
      { headers: { Authorization: authorization }, redirect: 'error' },
      'Chrome Web Store',
    )
    if (!response.ok) {
      throw new Error(await describeStoreFailure(response, 'fetchStatus'))
    }
    const body = readRecord(await response.json(), 'fetchStatus の応答')
    if (body.itemId !== extensionId) {
      throw new Error('fetchStatus の応答が対象の拡張と一致しません。')
    }
    return {
      published: readRevision(body.publishedItemRevisionStatus),
      submitted: readRevision(body.submittedItemRevisionStatus),
      takenDown: body.takenDown === true,
      uploadState: readApiConstant(body.lastAsyncUploadState),
      warned: body.warned === true,
    }
  }

  /** 二重送信を避けるため、POST は失敗しても自動で再送しない。 */
  const post = async (
    url: string,
    contentType: string,
    body: Uint8Array | string,
    operation: string,
  ): Promise<JsonObject> => {
    const unknownMessage = `${operation} の結果を確認できません。再実行の前に status で状態を確認してください。`
    let response: Response
    try {
      response = await runtime.fetchImpl(url, {
        body:
          typeof body === 'string' ? body : new Blob([new Uint8Array(body)]),
        headers: {
          Authorization: authorization,
          'Content-Type': contentType,
        },
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(POST_TIMEOUT_MS),
      })
    } catch (error) {
      throw new UnknownOutcomeError(unknownMessage, { cause: error })
    }
    if (response.status >= 500) {
      throw new UnknownOutcomeError(unknownMessage)
    }
    if (!response.ok) {
      throw new Error(await describeStoreFailure(response, operation))
    }
    try {
      return readRecord(await response.json(), `${operation} の応答`)
    } catch (error) {
      throw new UnknownOutcomeError(unknownMessage, { cause: error })
    }
  }

  return {
    fetchStatus,
    publish: async (): Promise<JsonObject> =>
      post(
        `${STORE_API}/${item}:publish`,
        'application/json',
        // 審査を通過しても自動公開せず、本人がダッシュボードで公開する。
        JSON.stringify({
          blockOnWarnings: true,
          publishType: 'STAGED_PUBLISH',
          skipReview: false,
        }),
        'publish',
      ),
    upload: async (zip: Uint8Array): Promise<JsonObject> =>
      post(
        `${STORE_API}/upload/${item}:upload`,
        'application/zip',
        zip,
        'upload',
      ),
  }
}

const assertStoreAcceptsVersion = (
  status: StoreStatus,
  version: string,
): void => {
  if (status.takenDown || status.warned) {
    throw new Error(
      `ストアから警告または掲載停止を受けています。${DASHBOARD_URL} で確認してください。`,
    )
  }
  if (status.uploadState === 'IN_PROGRESS') {
    throw new Error('別のアップロードが処理中です。完了後に確認してください。')
  }
  if (
    status.submitted !== undefined &&
    ACTIVE_SUBMISSION_STATES.has(status.submitted.state)
  ) {
    throw new Error(
      `version ${status.submitted.version ?? '不明'} が ${status.submitted.state} です。二重提出を避けるため停止しました。`,
    )
  }
  // 公開中なのに version が読めない場合は、比較できないため送信しない。
  if (status.published !== undefined) {
    if (status.published.version === undefined) {
      throw new Error('公開中の version を確認できないため停止しました。')
    }
    if (compareVersions(status.published.version, version) >= 0) {
      throw new Error(
        `公開中の version ${status.published.version} より新しい version が必要です。`,
      )
    }
  }
}

/**
 * ストアの状態だけを読み取る。
 *
 * @example
 * const status = await readStoreStatus(runtime, target)
 */
export const readStoreStatus = async (
  runtime: Runtime,
  target: StoreTarget,
): Promise<StoreStatus> => createStoreClient(runtime, target).fetchStatus()

/**
 * 照合済み ZIP を下書きとしてアップロードし、処理完了まで待つ。審査には出さない。
 *
 * @example
 * await uploadRelease(runtime, target, release)
 */
export const uploadRelease = async (
  runtime: Runtime,
  target: StoreTarget,
  release: Pick<VerifiedRelease, 'version' | 'zip'>,
): Promise<StoreStatus> => {
  const store = createStoreClient(runtime, target)
  assertStoreAcceptsVersion(await store.fetchStatus(), release.version)

  const uploaded = await store.upload(release.zip)
  if (
    uploaded.crxVersion !== undefined &&
    uploaded.crxVersion !== release.version
  ) {
    throw new Error('アップロードされた version が対象と一致しません。')
  }
  let state = readApiConstant(uploaded.uploadState)
  const deadline = runtime.now() + UPLOAD_POLL_LIMIT_MS
  // 開始直後は状態がまだ反映されず、未設定になる場合がある。
  while (
    state === 'IN_PROGRESS' ||
    state === 'UPLOAD_IN_PROGRESS' ||
    state === undefined
  ) {
    if (runtime.now() >= deadline) {
      throw new Error(
        'アップロード処理が時間内に終わりません。status で状態を確認してください。',
      )
    }
    // eslint-disable-next-line eslint/no-await-in-loop -- 次の確認まで順番に待つ
    await runtime.sleep(POLL_INTERVAL_MS)
    // eslint-disable-next-line eslint/no-await-in-loop -- 処理完了を順番に確認する
    state = (await store.fetchStatus()).uploadState
  }
  if (state !== 'SUCCEEDED') {
    throw new Error(`アップロードに失敗しました (${state})。`)
  }
  return store.fetchStatus()
}

/**
 * アップロード済みの下書きを審査へ提出する。提出済みなら何も送らない。
 *
 * @example
 * const { alreadySubmitted } = await submitRelease(runtime, target, '2.1.0')
 */
export const submitRelease = async (
  runtime: Runtime,
  target: StoreTarget,
  version: string,
): Promise<{
  readonly alreadySubmitted: boolean
  readonly status: StoreStatus
}> => {
  const store = createStoreClient(runtime, target)
  const isSubmitted = (status: StoreStatus): boolean =>
    status.submitted?.version === version &&
    ACTIVE_SUBMISSION_STATES.has(status.submitted.state)

  const before = await store.fetchStatus()
  if (isSubmitted(before)) {
    return { alreadySubmitted: true, status: before }
  }
  assertStoreAcceptsVersion(before, version)

  let unknownOutcome: UnknownOutcomeError | undefined
  try {
    await store.publish()
  } catch (error) {
    if (!(error instanceof UnknownOutcomeError)) {
      throw error
    }
    // 受理された可能性があるため、再送せず下の状態確認で判定する。
    unknownOutcome = error
  }

  const deadline = runtime.now() + SUBMIT_POLL_LIMIT_MS
  for (;;) {
    // eslint-disable-next-line eslint/no-await-in-loop -- 提出結果を順番に確認する
    const status = await store.fetchStatus()
    if (isSubmitted(status)) {
      return { alreadySubmitted: false, status }
    }
    if (
      status.submitted?.version !== undefined &&
      status.submitted.version !== version &&
      ACTIVE_SUBMISSION_STATES.has(status.submitted.state)
    ) {
      throw new Error(
        `想定外の version ${status.submitted.version} が提出されています。${DASHBOARD_URL} で提出を取り消してください。`,
      )
    }
    if (runtime.now() >= deadline) {
      throw (
        unknownOutcome ??
        new Error(
          '提出後の状態を確認できません。再実行の前に status で確認してください。',
        )
      )
    }
    // eslint-disable-next-line eslint/no-await-in-loop -- 次の確認まで順番に待つ
    await runtime.sleep(POLL_INTERVAL_MS)
  }
}

const escapeCell = (value: string): string =>
  value
    .replaceAll(/[\r\n]+/gu, ' ')
    .replaceAll(/[\\`|<>[\]*_]/gu, String.raw`\$&`)

const formatRevision = (revision: StoreRevision | undefined): string =>
  revision === undefined
    ? 'なし'
    : `${revision.version ?? 'version 不明'} (${revision.state})`

/**
 * job summary 用の Markdown を作る。外部由来の値は記号を無害化する。
 *
 * @example
 * formatSummary({ mode: 'status', result: '成功' })
 */
export const formatSummary = (report: {
  readonly extensionId?: string | undefined
  readonly mode: string
  readonly release?: VerifiedRelease | undefined
  readonly result: string
  readonly status?: StoreStatus | undefined
}): string => {
  const { extensionId, release, status } = report
  const rows: [string, string][] = [
    ['操作', escapeCell(report.mode)],
    ['結果', escapeCell(report.result)],
  ]
  if (release !== undefined) {
    rows.push(
      ['version', escapeCell(release.version)],
      ['commit', release.commit],
      ['ZIP SHA-256', release.sha256],
      ['GitHub Release', release.releaseUrl],
    )
  }
  if (status !== undefined) {
    rows.push(
      ['公開中', escapeCell(formatRevision(status.published))],
      ['提出中', escapeCell(formatRevision(status.submitted))],
      ['直近のアップロード', escapeCell(status.uploadState ?? '記録なし')],
    )
  }
  if (extensionId !== undefined) {
    rows.push([
      '公開ページ',
      `https://chromewebstore.google.com/detail/${extensionId}`,
    ])
  }
  rows.push(['ダッシュボード', DASHBOARD_URL])
  return [
    '## Chrome Web Store',
    '',
    '| 項目 | 値 |',
    '| --- | --- |',
    ...rows.map(([label, value]) => `| ${label} | ${value} |`),
    '',
  ].join('\n')
}

const readZipManifest = (zip: Uint8Array): unknown => {
  const directory = mkdtempSync(path.join(tmpdir(), 'tabbin-store-'))
  try {
    const zipPath = path.join(directory, 'extension.zip')
    writeFileSync(zipPath, zip)
    // 引数配列で起動し、shell に値を解釈させない。
    return parseJson(
      execFileSync('unzip', ['-p', zipPath, 'manifest.json'], {
        encoding: 'utf8',
      }),
    )
  } finally {
    rmSync(directory, { force: true, recursive: true })
  }
}

const readExtensionId = (): string => {
  const pins = readRecord(
    parseJson(
      readFileSync(
        path.join(import.meta.dirname, 'published-artifacts.json'),
        'utf8',
      ),
    ),
    'published-artifacts.json',
  )
  return readString(
    readRecord(pins.chrome, 'Chrome の公開情報').extensionId,
    EXTENSION_ID_PATTERN,
    '拡張 ID',
  )
}

const requireEnvironment = (name: string): string => {
  const value = process.env[name]
  if (value === undefined || value === '') {
    throw new Error(`${name} が未設定です。`)
  }
  return value
}

const appendGitHubFile = (variable: string, content: string): void => {
  const filePath = process.env[variable]
  if (filePath !== undefined && filePath !== '') {
    appendFileSync(filePath, `${content}\n`)
  }
}

const main = async (): Promise<void> => {
  const runtime: Runtime = {
    fetchImpl: async (url, init) => fetch(url, init),
    now: () => Date.now(),
    readZipManifest,
    sleep: async (milliseconds) =>
      new Promise((resolve) => {
        setTimeout(resolve, milliseconds)
      }),
  }
  const command = process.argv[2] ?? ''
  let extensionId: string | undefined
  let release: VerifiedRelease | undefined
  let status: StoreStatus | undefined
  let result = '失敗'
  try {
    if (!['status', 'submit', 'upload', 'verify'].includes(command)) {
      throw new Error(
        '操作は verify / status / upload / submit のいずれかです。',
      )
    }
    extensionId = readExtensionId()
    const repository = requireEnvironment('GITHUB_REPOSITORY')
    const githubToken = requireEnvironment('GITHUB_TOKEN')
    if (command === 'verify') {
      const mode = requireEnvironment('STORE_MODE')
      await assertProtectedEnvironments(runtime, {
        environments:
          mode === 'upload-and-submit'
            ? [UPLOAD_ENVIRONMENT, PUBLISH_ENVIRONMENT]
            : [UPLOAD_ENVIRONMENT],
        githubToken,
        repository,
      })
    }
    release = await verifyRelease(runtime, {
      expectedSha256:
        command === 'verify'
          ? undefined
          : readString(
              process.env.EXPECTED_SHA256,
              SHA256_PATTERN,
              'EXPECTED_SHA256',
            ),
      githubToken,
      repository,
      tag: requireEnvironment('RELEASE_TAG'),
    })
    if (command === 'verify') {
      appendGitHubFile('GITHUB_OUTPUT', `sha256=${release.sha256}`)
      result = 'Release の照合に成功'
      return
    }
    const target: StoreTarget = {
      extensionId,
      publisherId: requireEnvironment('CWS_PUBLISHER_ID'),
      token: requireEnvironment('CWS_ACCESS_TOKEN'),
    }
    if (command === 'status') {
      status = await readStoreStatus(runtime, target)
      result = '状態を取得'
    } else if (command === 'upload') {
      status = await uploadRelease(runtime, target, release)
      result = '下書きをアップロード（審査には未提出）'
    } else {
      const submission = await submitRelease(runtime, target, release.version)
      status = submission.status
      result = submission.alreadySubmitted
        ? '同じ version を提出済みのため送信なし'
        : '審査へ提出（承認後も自動公開なし）'
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : '不明なエラー'
    result = `失敗: ${message}`
    // 改行を除き、外部の値が workflow command として解釈されるのを防ぐ。
    console.error(message.replaceAll(/[\r\n]+/gu, ' '))
    process.exitCode = 1
  } finally {
    const summary = formatSummary({
      extensionId,
      mode: command,
      release,
      result,
      status,
    })
    appendGitHubFile('GITHUB_STEP_SUMMARY', summary)
    console.log(summary)
  }
}

if (import.meta.main) {
  await main()
}
