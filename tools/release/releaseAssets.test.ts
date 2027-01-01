import { createHash } from 'node:crypto'

import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import { verifyContents } from './prepareRelease'
import {
  attachAssets,
  checkTarget,
  pendingCommit,
  verifyActionOutput,
} from './publishRelease'
import { bundleDigest, releaseFiles } from './releaseFiles'

const sha = 'a'.repeat(40)
const version = '2.1.0'
const target = { sha, version }
const json = (value: unknown) => Buffer.from(JSON.stringify(value))
const digest = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex')
const fixture = (
  options: {
    manifest?: string
    secret?: string
    source?: string
    extra?: string
    gitSha?: string
    checksum?: string
    sbomVersion?: string
  } = {},
) => {
  const zip = Buffer.from(
    zipSync({
      'manifest.json': json({ version: options.manifest ?? version }),
      'index.js': strToU8(options.secret ?? 'safe'),
    }),
  )
  const bytes = new Map<string, Buffer>()
  const artifacts = ['chrome', 'firefox'].map((browser) => {
    const fileName = `tabbin-${version}-${browser}.zip`
    bytes.set(fileName, zip)
    return { browser, fileName, sha256: options.checksum ?? digest(zip) }
  })
  bytes.set(
    'tabbin-2.1.0-sources.zip',
    Buffer.from(
      zipSync({
        'package.json': json({
          name: 'tabbin',
          version: options.source ?? version,
        }),
        [options.extra ?? 'src/main.ts']: strToU8('content'),
      }),
    ),
  )
  const sbom = {
    fileName: 'tabbin-2.1.0-sbom.cdx.json',
    format: 'CycloneDX',
    specVersion: '1.6',
  }
  bytes.set(
    sbom.fileName,
    json({
      bomFormat: 'CycloneDX',
      specVersion: '1.6',
      metadata: {
        component: {
          type: 'application',
          name: 'tabbin',
          version: options.sbomVersion ?? version,
          properties: [{ name: 'gitSha', value: sha }],
        },
      },
      components: [{ name: 'react' }],
    }),
  )
  bytes.set(
    'tabbin-2.1.0-build-metadata.json',
    json({
      appName: 'tabbin',
      appVersion: version,
      gitSha: options.gitSha ?? sha,
      artifacts,
      sbom,
      bunLockSha256: sha256Lock,
    }),
  )
  bytes.set('unknown.zip', Buffer.from('ignored'))
  return releaseFiles(version, (name) => bytes.get(name))
}
const sha256Lock = 'b'.repeat(64)
describe('release files', () => {
  it('accepts exactly the five canonical assets and binds every byte to the gate', () => {
    const files = fixture()
    expect(files.map((f) => f.name).toSorted()).toEqual([
      'tabbin-2.1.0-build-metadata.json',
      'tabbin-2.1.0-chrome.zip',
      'tabbin-2.1.0-firefox.zip',
      'tabbin-2.1.0-sbom.cdx.json',
      'tabbin-2.1.0-sources.zip',
    ])
    verifyContents(files, target, sha256Lock)
    expect(bundleDigest(files)).not.toBe(
      bundleDigest(fixture({ extra: 'src/other.ts' })),
    )
    expect(() => releaseFiles(version, () => undefined)).toThrow(
      /存在しません/u,
    )
    expect(() => releaseFiles('../1.2.3', () => json({}))).toThrow(/version/u)
  })

  it.each([
    { manifest: '2.0.0' },
    { source: '2.0.0' },
    { gitSha: 'f'.repeat(40) },
    { checksum: '0'.repeat(64) },
    { sbomVersion: '2.0.0' },
    { extra: '.env.local' },
    { extra: 'profile/History' },
    { extra: '../data' },
    { secret: `ghp_${'A'.repeat(36)}` },
  ])('rejects invalid or private content %j', (options) => {
    expect(() => verifyContents(fixture(options), target, sha256Lock)).toThrow(
      /Invalid|一致しません|秘密情報/u,
    )
  })
})
const pull = {
  title: 'chore(develop): release 2.1.0',
  merged: true,
  base: { ref: 'develop' },
  head: {
    ref: 'release-please--branches--develop--components--tabbin',
    repo: { full_name: 'haruto-yamada1/TABBIN' },
  },
  merge_commit_sha: sha,
}
const release = { tag_name: version, id: 42, draft: false, prerelease: false }
const files = fixture()
const assets = files.map(({ name, sha256 }) => ({
  name,
  state: 'uploaded',
  digest: `sha256:${sha256}`,
}))
const server = (initial: unknown[], tag = sha) => {
  const remote = [...initial]
  const sent: string[] = []
  const api = async (path: string, body?: Buffer) => {
    if (path === `git/ref/tags/${version}`) {
      return { ref: `refs/tags/${version}` }
    }
    if (path.startsWith('commits/refs%2Ftags%2F')) {
      return { sha: tag }
    }
    if (path === `releases/tags/${version}`) {
      return release
    }
    if (path === 'releases/42/assets?per_page=100') {
      return remote
    }
    if (body && path.startsWith('releases/42/assets?name=')) {
      const name = path.slice(path.indexOf('=') + 1)
      sent.push(name)
      const result = {
        name,
        state: 'uploaded',
        digest: `sha256:${digest(body)}`,
      }
      remote.push(result)
      return result
    }
    throw new Error('unexpected request')
  }
  return { api, sent }
}
describe('release publication', () => {
  it('only selects a single merged release PR reachable from the protected ref', async () => {
    const api = async (path: string) => {
      if (path.startsWith('issues?')) {
        return [{ number: 1, pull_request: { merged_at: 'date' } }]
      }
      if (path === 'pulls/1') {
        return pull
      }
      if (path === `compare/${sha}...${sha}`) {
        return { status: 'identical' }
      }
      throw new Error('unexpected request')
    }
    await expect(
      checkTarget(
        async (path) =>
          path.startsWith('git/') || path.startsWith('releases/')
            ? undefined
            : api(path),
        target,
        sha,
      ),
    ).resolves.toBe(true)
    await expect(pendingCommit(api, sha)).resolves.toBe(sha)
    await expect(pendingCommit(api, sha, '2.1.1')).rejects.toThrow(/版が/u)
    await expect(
      pendingCommit(
        async (path) =>
          path === 'pulls/1'
            ? {
                ...pull,
                head: { ...pull.head, repo: { full_name: 'fork/TABBIN' } },
              }
            : api(path),
        sha,
      ),
    ).rejects.toThrow(/Release PR/u)
    await expect(pendingCommit(async () => [], sha)).resolves.toBeUndefined()
    await expect(
      pendingCommit(
        async () =>
          Array.from({ length: 2 }, () => ({
            number: 1,
            pull_request: { merged_at: 'date' },
          })),
        sha,
      ),
    ).rejects.toThrow(/1件/u)
    await expect(
      pendingCommit(
        async (path) =>
          path.startsWith('compare/') ? { status: 'diverged' } : api(path),
        sha,
      ),
    ).rejects.toThrow(/含まれません/u)
  })

  it('refuses a moved tag, wrong action output or stale candidate', async () => {
    const output = {
      CREATE_RELEASE: 'true',
      RELEASE_CREATED: 'true',
      TAG_NAME: version,
      TAG_SHA: sha,
    }
    verifyActionOutput(target, output)
    expect(() =>
      verifyActionOutput(target, { ...output, TAG_NAME: 'v2.1.0' }),
    ).toThrow(/出力/u)
    expect(() =>
      verifyActionOutput(target, { ...output, TAG_SHA: 'c'.repeat(40) }),
    ).toThrow(/出力/u)
    const { api, sent } = server([], 'c'.repeat(40))
    await expect(attachAssets(api, target, files)).rejects.toThrow(/tag/)
    await expect(
      checkTarget(
        async (path) => (path.startsWith('issues?') ? [] : undefined),
        target,
        sha,
      ),
    ).rejects.toThrow(/変わりました/u)
    expect(sent).toEqual([])
  })

  it('uploads only missing assets and rechecks all digests on retry', async () => {
    const { api, sent } = server(assets.slice(0, 2))
    await expect(checkTarget(api, target, sha)).resolves.toBe(false)
    await attachAssets(api, target, files)
    await attachAssets(api, target, files)
    expect(sent).toEqual(assets.slice(2).map((x) => x.name))
  })

  it.each([
    [{ ...assets[4], digest: null }],
    [{ ...assets[4], digest: 'sha256:bad' }],
    [assets[4], assets[4]],
    [{ ...assets[4], state: 'starter' }],
    [{ name: 'other.zip' }],
  ])('rejects conflicts before the first write (%j)', async (...initial) => {
    const { api, sent } = server(initial)
    await expect(attachAssets(api, target, files)).rejects.toThrow(
      /不一致|重複/u,
    )
    expect(sent).toEqual([])
  })

  it('stops on a failed upload and resumes without replacing earlier files', async () => {
    const { api, sent } = server([])
    await expect(
      attachAssets(
        async (path, body) => {
          if (body && sent.length === 1) {
            throw new Error('422')
          }
          return api(path, body)
        },
        target,
        files,
      ),
    ).rejects.toThrow('422')
    await attachAssets(api, target, files)
    expect(sent).toEqual(assets.map((x) => x.name))
  })
})
