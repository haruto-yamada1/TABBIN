import { createHash } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import {
  formatSummary,
  readStoreStatus,
  submitRelease,
  uploadRelease,
} from './chromeWebStore'
import type { Runtime } from './githubRelease'
import {
  assertProtectedEnvironments,
  compareVersions,
  verifyRelease,
} from './githubRelease'

type Call = {
  readonly body: BodyInit | null | undefined
  readonly headers: Headers
  readonly method: string
  readonly redirect: RequestRedirect | undefined
  readonly url: string
}
type Reply = () => Response

const VERSION = '2.1.0'
const COMMIT = 'a'.repeat(40)
const EXTENSION_ID = 'dljblklbpmoocinnlcejeokopmfoldaj'
const ZIP = new TextEncoder().encode('verified zip bytes')
const ZIP_SHA256 = createHash('sha256').update(ZIP).digest('hex')
const TOKEN = 'secret-store-token'
const target = {
  extensionId: EXTENSION_ID,
  publisherId: 'publisher-1',
  token: TOKEN,
}
const release = { version: VERSION, zip: ZIP }

const json =
  (body: unknown, status = 200, headers: Record<string, string> = {}): Reply =>
  () =>
    Response.json(body, { headers, status })
const disconnect: Reply = () => {
  throw new TypeError(`network failure ${TOKEN}`)
}

const createRuntime = (
  route: (call: Call) => Reply | undefined,
  manifest: unknown = { version: VERSION },
) => {
  const calls: Call[] = []
  const sleeps: number[] = []
  let time = 0
  const runtime: Runtime = {
    fetchImpl: async (url, init) => {
      const call: Call = {
        body: init.body,
        headers: new Headers(init.headers),
        method: init.method ?? 'GET',
        redirect: init.redirect,
        url,
      }
      calls.push(call)
      const reply = route(call)
      if (reply === undefined) {
        throw new Error(`unexpected request: ${call.method} ${url}`)
      }
      return reply()
    },
    now: () => time,
    readZipManifest: () => manifest,
    sleep: async (milliseconds) => {
      sleeps.push(milliseconds)
      time += milliseconds
    },
  }
  return {
    calls,
    posts: () => calls.filter((call) => call.method === 'POST'),
    runtime,
    sleeps,
  }
}

/** 応答を順番に返し、最後の応答は繰り返す。 */
const createStore = (statuses: Reply[], post?: Reply) => {
  let index = 0
  return createRuntime((call) => {
    if (call.method === 'POST') {
      return post
    }
    const reply = statuses[Math.min(index, statuses.length - 1)]
    index += 1
    return reply
  })
}

const revision = (state: string, version: string) => ({
  distributionChannels: [{ crxVersion: version, deployPercentage: 100 }],
  state,
})
const status = (overrides: Record<string, unknown> = {}): Reply =>
  json({
    itemId: EXTENSION_ID,
    publishedItemRevisionStatus: revision('PUBLISHED', '2.0.20'),
    ...overrides,
  })
const pending = (version = VERSION): Reply =>
  status({ submittedItemRevisionStatus: revision('PENDING_REVIEW', version) })
const succeeded = status({ lastAsyncUploadState: 'SUCCEEDED' })

const createGitHub = (
  overrides: {
    comparison?: string
    commit?: string
    manifest?: unknown
    metadata?: Record<string, unknown>
    release?: Record<string, unknown>
    zip?: Uint8Array
  } = {},
) => {
  const metadata = new TextEncoder().encode(
    JSON.stringify({
      appVersion: VERSION,
      artifacts: [
        {
          browser: 'chrome',
          fileName: `tabbin-${VERSION}-chrome.zip`,
          sha256: ZIP_SHA256,
        },
      ],
      gitSha: COMMIT,
      sourceArtifacts: [],
      ...overrides.metadata,
    }),
  )
  const bytes =
    (content: Uint8Array): Reply =>
    () =>
      new Response(new Blob([new Uint8Array(content)]))
  return createRuntime(({ url }) => {
    if (url.endsWith(`/releases/tags/${VERSION}`)) {
      return json({
        assets: [
          {
            digest: `sha256:${ZIP_SHA256}`,
            id: 1,
            name: `tabbin-${VERSION}-chrome.zip`,
          },
          {
            digest: null,
            id: 2,
            name: `tabbin-${VERSION}-build-metadata.json`,
          },
        ],
        draft: false,
        prerelease: false,
        tag_name: VERSION,
        ...overrides.release,
      })
    }
    if (url.endsWith(`/commits/refs%2Ftags%2F${VERSION}`)) {
      return json({ sha: overrides.commit ?? COMMIT })
    }
    if (url.includes('/compare/')) {
      return json({ status: overrides.comparison ?? 'ahead' })
    }
    if (url.endsWith('/releases/assets/1')) {
      return bytes(overrides.zip ?? ZIP)
    }
    if (url.endsWith('/releases/assets/2')) {
      return bytes(metadata)
    }
    return undefined
  }, overrides.manifest)
}
const source = {
  githubToken: 'github-token',
  repository: 'owner/repo',
  tag: VERSION,
}

describe('compareVersions', () => {
  it('compares numerically', () => {
    expect(compareVersions('2.0.10', '2.0.9')).toBeGreaterThan(0)
    expect(compareVersions('2.1', '2.1.0')).toBe(0)
    expect(compareVersions('2.0.20', '2.1.0')).toBeLessThan(0)
  })
})

describe('verifyRelease', () => {
  it('returns the release only after every identity matches', async () => {
    const github = createGitHub()
    await expect(
      verifyRelease(github.runtime, { ...source, expectedSha256: ZIP_SHA256 }),
    ).resolves.toMatchObject({
      commit: COMMIT,
      sha256: ZIP_SHA256,
      version: VERSION,
    })
    expect(
      github.calls.every((call) =>
        call.url.startsWith('https://api.github.com/repos/owner/repo/'),
      ),
    ).toBe(true)
  })

  it.each(['v2.1.0', '2.1', '../2.1.0', 'https://example.com/a.zip', ''])(
    'rejects the tag %j before any request',
    async (tag) => {
      const github = createGitHub()
      await expect(
        verifyRelease(github.runtime, { ...source, tag }),
      ).rejects.toThrow('tag')
      expect(github.calls).toHaveLength(0)
    },
  )

  it.each([
    ['draft', { release: { draft: true } }, '正式な'],
    ['prerelease', { release: { prerelease: true } }, '正式な'],
    ['missing assets', { release: { assets: [] } }, 'ちょうど1個'],
    ['unmerged commit', { comparison: 'diverged' }, 'develop / main'],
    ['commit', { commit: 'b'.repeat(40) }, 'gitSha'],
    ['app version', { metadata: { appVersion: '2.0.9' } }, 'appVersion'],
    ['artifact list', { metadata: { artifacts: [] } }, 'Chrome artifact'],
    ['GitHub digest', { zip: new Uint8Array([1]) }, 'digest'],
    ['manifest', { manifest: { version: '2.0.9' } }, 'manifest version'],
  ])('rejects a mismatched %s', async (_label, overrides, message) => {
    await expect(
      verifyRelease(createGitHub(overrides).runtime, source),
    ).rejects.toThrow(message)
  })

  it('rejects duplicate asset names', async () => {
    const asset = { id: 1, name: `tabbin-${VERSION}-chrome.zip` }
    await expect(
      verifyRelease(
        createGitHub({ release: { assets: [asset, asset] } }).runtime,
        source,
      ),
    ).rejects.toThrow('ちょうど1個')
  })

  it('rejects a ZIP that differs from the recorded checksum', async () => {
    const artifact = {
      browser: 'chrome',
      fileName: `tabbin-${VERSION}-chrome.zip`,
      sha256: '0'.repeat(64),
    }
    await expect(
      verifyRelease(
        createGitHub({ metadata: { artifacts: [artifact] } }).runtime,
        source,
      ),
    ).rejects.toThrow('metadata と一致しません')
  })

  it('rejects a release changed while waiting for approval', async () => {
    await expect(
      verifyRelease(createGitHub().runtime, {
        ...source,
        expectedSha256: '0'.repeat(64),
      }),
    ).rejects.toThrow('承認前')
  })
})

describe('assertProtectedEnvironments', () => {
  const environment = {
    deployment_branch_policy: {
      custom_branch_policies: true,
      protected_branches: false,
    },
    protection_rules: [
      { reviewers: [{ type: 'User' }], type: 'required_reviewers' },
    ],
  }
  const develop = { name: 'develop', type: 'branch' }
  const check = async (
    reply: Reply,
    policies: unknown[] = [develop],
  ): Promise<void> =>
    assertProtectedEnvironments(
      createRuntime(({ url }) =>
        url.includes('/deployment-branch-policies')
          ? json({ branch_policies: policies, total_count: policies.length })
          : reply,
      ).runtime,
      { ...source, environments: ['chrome-web-store-upload'] },
    )

  it.each([[develop], [{ name: 'develop' }]])(
    'accepts reviewers with deployments limited to %j',
    async (policy) => {
      await expect(check(json(environment), [policy])).resolves.toBeUndefined()
    },
  )

  it.each([
    ['no reviewer', { ...environment, protection_rules: [] }],
    ['no branch policy', { ...environment, deployment_branch_policy: null }],
    [
      'any protected branch',
      {
        ...environment,
        deployment_branch_policy: {
          custom_branch_policies: false,
          protected_branches: true,
        },
      },
    ],
  ])('rejects an environment with %s', async (_label, body) => {
    await expect(check(json(body))).rejects.toThrow('develop だけ')
  })

  it.each([
    ['no branch', []],
    ['another branch', [{ name: 'main', type: 'branch' }]],
    ['an additional branch', [develop, { name: 'main', type: 'branch' }]],
    ['a wildcard', [{ name: '*', type: 'branch' }]],
    ['a tag', [{ name: 'develop', type: 'tag' }]],
  ])('rejects a policy allowing %s', async (_label, policies) => {
    await expect(check(json(environment), policies)).rejects.toThrow(
      'develop だけ',
    )
  })

  it('rejects an environment that does not exist', async () => {
    await expect(check(json({}, 404))).rejects.toThrow('見つかりません')
  })
})

describe('readStoreStatus', () => {
  it('retries reads and honors Retry-After', async () => {
    const store = createStore([
      json({}, 429, { 'retry-after': '7' }),
      json({}, 503),
      disconnect,
      pending(),
    ])
    await expect(readStoreStatus(store.runtime, target)).resolves.toMatchObject(
      {
        published: { state: 'PUBLISHED', version: '2.0.20' },
        submitted: { state: 'PENDING_REVIEW', version: VERSION },
      },
    )
    expect(store.sleeps).toEqual([7000, 2000, 4000])
    expect(store.calls[0]?.redirect).toBe('error')
  })

  it('stops retrying at the limit', async () => {
    const store = createStore([json({}, 503)])
    await expect(readStoreStatus(store.runtime, target)).rejects.toThrow('503')
    expect(store.calls).toHaveLength(4)
  })

  it('does not wait for an excessive Retry-After', async () => {
    const store = createStore([json({}, 429, { 'retry-after': '3600' })])
    await expect(readStoreStatus(store.runtime, target)).rejects.toThrow('429')
    expect(store.sleeps).toEqual([])
  })

  it.each([401, 403])('explains HTTP %i without echoing it', async (code) => {
    const store = createStore([json({ error: { message: TOKEN } }, code)])
    const failure = readStoreStatus(store.runtime, target)
    await expect(failure).rejects.toThrow('権限')
    await expect(failure).rejects.not.toThrow(TOKEN)
  })

  it('rejects a response for another item', async () => {
    const store = createStore([status({ itemId: 'p'.repeat(32) })])
    await expect(readStoreStatus(store.runtime, target)).rejects.toThrow(
      '対象の拡張',
    )
  })
})

describe('uploadRelease', () => {
  it('uploads the verified bytes once and never publishes', async () => {
    const store = createStore(
      [status(), succeeded],
      json({ crxVersion: VERSION, uploadState: 'SUCCEEDED' }),
    )
    await uploadRelease(store.runtime, target, release)
    expect(store.posts().map((call) => call.url)).toEqual([
      `https://chromewebstore.googleapis.com/upload/v2/publishers/publisher-1/items/${EXTENSION_ID}:upload`,
    ])
    const [post] = store.posts()
    expect(post?.redirect).toBe('error')
    await expect(new Response(post?.body ?? null).bytes()).resolves.toEqual(ZIP)
  })

  it.each([
    ['takedown', status({ takenDown: true }), '掲載停止'],
    ['warning', status({ warned: true }), '警告'],
    ['pending review', pending('2.0.21'), '二重提出'],
    ['same version in review', pending(), '二重提出'],
    [
      'staged release',
      status({ submittedItemRevisionStatus: revision('STAGED', '2.0.21') }),
      '二重提出',
    ],
    [
      'running upload',
      status({ lastAsyncUploadState: 'IN_PROGRESS' }),
      '処理中',
    ],
    [
      'published version',
      status({ publishedItemRevisionStatus: revision('PUBLISHED', VERSION) }),
      '新しい version',
    ],
    [
      'unreadable published version',
      status({ publishedItemRevisionStatus: { state: 'PUBLISHED' } }),
      '確認できない',
    ],
  ])('sends nothing on %s', async (_label, reply, message) => {
    const store = createStore([reply])
    await expect(uploadRelease(store.runtime, target, release)).rejects.toThrow(
      message,
    )
    expect(store.posts()).toHaveLength(0)
  })

  it('allows a new upload after a rejected submission', async () => {
    const store = createStore(
      [status({ submittedItemRevisionStatus: revision('REJECTED', '2.0.21') })],
      json({ uploadState: 'SUCCEEDED' }),
    )
    await uploadRelease(store.runtime, target, release)
    expect(store.posts()).toHaveLength(1)
  })

  it('polls until an asynchronous upload finishes', async () => {
    const store = createStore(
      [
        status(),
        status(),
        status({ lastAsyncUploadState: 'IN_PROGRESS' }),
        succeeded,
      ],
      json({ uploadState: 'IN_PROGRESS' }),
    )
    await uploadRelease(store.runtime, target, release)
    expect(store.sleeps).toEqual([10_000, 10_000, 10_000])
    expect(store.posts()).toHaveLength(1)
  })

  it('times out a stuck upload', async () => {
    const store = createStore(
      [status(), status({ lastAsyncUploadState: 'IN_PROGRESS' })],
      json({ uploadState: 'IN_PROGRESS' }),
    )
    await expect(uploadRelease(store.runtime, target, release)).rejects.toThrow(
      '時間内',
    )
    expect(store.posts()).toHaveLength(1)
  })

  it.each(['FAILED', 'NOT_FOUND', 'SOMETHING_NEW'])(
    'fails on the upload state %s',
    async (uploadState) => {
      const store = createStore([status()], json({ uploadState }))
      await expect(
        uploadRelease(store.runtime, target, release),
      ).rejects.toThrow(uploadState)
    },
  )

  it('fails when the store reports another version', async () => {
    const store = createStore(
      [status()],
      json({ crxVersion: '9.9.9', uploadState: 'SUCCEEDED' }),
    )
    await expect(uploadRelease(store.runtime, target, release)).rejects.toThrow(
      'version',
    )
  })

  it.each([
    ['network failure', disconnect, '結果を確認できません'],
    ['HTTP 503', json({}, 503), '結果を確認できません'],
    ['HTTP 429', json({}, 429), '429'],
    [
      'HTTP 400',
      json({ error: { message: TOKEN, status: 'INVALID_ARGUMENT' } }, 400),
      'INVALID_ARGUMENT',
    ],
  ])('does not resend after %s', async (_label, reply, message) => {
    const store = createStore([status()], reply)
    const failure = uploadRelease(store.runtime, target, release)
    await expect(failure).rejects.toThrow(message)
    await expect(failure).rejects.not.toThrow(TOKEN)
    expect(store.posts()).toHaveLength(1)
  })
})

describe('submitRelease', () => {
  it('requests a staged publish and confirms the version', async () => {
    const store = createStore([succeeded, pending()], json({}))
    await expect(
      submitRelease(store.runtime, target, VERSION),
    ).resolves.toMatchObject({ alreadySubmitted: false })
    const [post] = store.posts()
    expect(post?.url).toMatch(/:publish$/u)
    await expect(new Response(post?.body ?? null).json()).resolves.toEqual({
      blockOnWarnings: true,
      publishType: 'STAGED_PUBLISH',
      skipReview: false,
    })
  })

  it.each(['PENDING_REVIEW', 'STAGED'])(
    'sends nothing when the same version is %s',
    async (state) => {
      const store = createStore([
        status({ submittedItemRevisionStatus: revision(state, VERSION) }),
      ])
      await expect(
        submitRelease(store.runtime, target, VERSION),
      ).resolves.toMatchObject({ alreadySubmitted: true })
      expect(store.posts()).toHaveLength(0)
    },
  )

  it('sends nothing when another version is in review', async () => {
    const store = createStore([pending('2.0.21')])
    await expect(submitRelease(store.runtime, target, VERSION)).rejects.toThrow(
      '二重提出',
    )
    expect(store.posts()).toHaveLength(0)
  })

  it('resolves an unknown outcome by reading the status', async () => {
    const store = createStore([succeeded, succeeded, pending()], disconnect)
    await expect(
      submitRelease(store.runtime, target, VERSION),
    ).resolves.toMatchObject({ alreadySubmitted: false })
    expect(store.posts()).toHaveLength(1)
  })

  it('fails without resending when the outcome stays unknown', async () => {
    const store = createStore([succeeded], disconnect)
    await expect(submitRelease(store.runtime, target, VERSION)).rejects.toThrow(
      '結果を確認できません',
    )
    expect(store.posts()).toHaveLength(1)
  })

  it('reports a different submitted version', async () => {
    const store = createStore([succeeded, pending('2.0.99')], json({}))
    await expect(submitRelease(store.runtime, target, VERSION)).rejects.toThrow(
      '2.0.99',
    )
  })

  it('stops when the store rejects the submission', async () => {
    const store = createStore([succeeded], json({}, 400))
    await expect(submitRelease(store.runtime, target, VERSION)).rejects.toThrow(
      '400',
    )
    expect(store.calls).toHaveLength(2)
  })
})

describe('formatSummary', () => {
  it('records traceable values and neutralizes Markdown', () => {
    const summary = formatSummary({
      extensionId: EXTENSION_ID,
      mode: 'upload',
      release: {
        commit: COMMIT,
        releaseUrl: 'https://github.com/owner/repo/releases/tag/2.1.0',
        sha256: ZIP_SHA256,
        version: VERSION,
        zip: ZIP,
      },
      result: '失敗: <img>|\n[x](https://example.com)',
    })
    expect(summary).toContain(`| commit | ${COMMIT} |`)
    expect(summary).toContain(`| ZIP SHA-256 | ${ZIP_SHA256} |`)
    expect(summary).toContain(
      String.raw`失敗: \<img\>\| \[x\](https://example.com)`,
    )
  })
})
