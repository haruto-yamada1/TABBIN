import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { unzipSync } from 'fflate'
import { z } from 'zod'

import { bundleDigest, hash, readBundle, releaseTarget } from './releaseFiles'
import type { ReleaseFile, Target } from './releaseFiles'
import { readZipManifest } from './zipManifest'

// ZIP はディスクに展開せず、検出値・パスをログに書かない。
const privatePath =
  /(?:^|\/)(?:\.env(?:\..*)?|\.git|\.npmrc|\.ssh|\.aws|cookies(?:\.sqlite)?|history|places\.sqlite|login data|local storage|indexeddb|user data|profiles?|bookmarks|logins\.json|storage\.json|tabbin[-_]backup[^/]*|[^/]+\.(?:pem|p12|key|sqlite|log|har))(?=\/|$)/iu
const credential =
  /-----BEGIN (?:[\w ]+ )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,}|AKIA[A-Z0-9]{16}|sk-(?:proj-)?[\w-]{32,}|ya29\.[\w-]{30,}/u

const scan = (name: string, bytes: Uint8Array) => {
  if (
    name.startsWith('/') ||
    name.includes('\\') ||
    name.split('/').includes('..') ||
    privatePath.test(name) ||
    credential.test(Buffer.from(bytes).toString('latin1'))
  ) {
    throw new Error(
      '配布対象に不正なパス、秘密情報または利用者データの疑いがあります。',
    )
  }
}

const inspectZip = (file: ReleaseFile, version: string) => {
  const entries = unzipSync(file.bytes)
  for (const [name, bytes] of Object.entries(entries)) {
    scan(name, bytes)
  }
  if (file.name.endsWith('-sources.zip')) {
    const pkg = entries['package.json']
    if (!pkg) {
      throw new Error('sources ZIP に package.json がありません。')
    }
    z.object({ name: z.literal('tabbin'), version: z.literal(version) }).parse(
      JSON.parse(new TextDecoder().decode(pkg)),
    )
  } else {
    z.object({ version: z.literal(version) }).parse(readZipManifest(file.bytes))
  }
}

export const verifyContents = (
  files: ReleaseFile[],
  { version, sha }: Target,
  lockHash: string,
) => {
  const get = (suffix: string) => {
    const file = files.find(
      (item) => item.name === `tabbin-${version}-${suffix}`,
    )
    if (!file) {
      throw new Error(`${suffix} がありません。`)
    }
    return file
  }
  for (const file of files) {
    if (file.name.endsWith('.zip')) {
      inspectZip(file, version)
    } else {
      scan(file.name, file.bytes)
    }
  }
  const sbom = get('sbom.cdx.json')
  const metadata = z
    .object({
      appName: z.literal('tabbin'),
      appVersion: z.literal(version),
      gitSha: z.literal(sha),
      bunLockSha256: z.literal(lockHash),
      sbom: z.object({
        fileName: z.literal(sbom.name),
        format: z.literal('CycloneDX'),
        specVersion: z.literal('1.6'),
      }),
      artifacts: z
        .array(
          z.object({
            browser: z.string(),
            fileName: z.string(),
            sha256: z.string(),
          }),
        )
        .length(2),
    })
    .parse(JSON.parse(get('build-metadata.json').bytes.toString()))
  for (const browser of ['chrome', 'firefox']) {
    const zip = get(`${browser}.zip`)
    if (
      !metadata.artifacts.some(
        (item) =>
          item.browser === browser &&
          item.fileName === zip.name &&
          item.sha256 === zip.sha256,
      )
    ) {
      throw new Error(`${browser} の ZIP が metadata と一致しません。`)
    }
  }
  z.object({
    bomFormat: z.literal('CycloneDX'),
    specVersion: z.literal('1.6'),
    metadata: z.object({
      component: z.object({
        type: z.literal('application'),
        name: z.literal('tabbin'),
        version: z.literal(version),
        properties: z
          .array(z.object({ name: z.literal('gitSha'), value: z.literal(sha) }))
          .length(1),
      }),
    }),
    components: z.array(z.object({ name: z.string() })).min(1),
  }).parse(JSON.parse(sbom.bytes.toString()))
}

if (import.meta.main) {
  const target = releaseTarget(process.env.RELEASE_SHA)
  const files = readBundle('.output', target.version)
  verifyContents(files, target, hash(readFileSync('bun.lock')))
  const directory = join(
    z.string().min(1).parse(process.env.RUNNER_TEMP),
    'verified-release',
  )
  mkdirSync(directory)
  for (const file of files) {
    writeFileSync(join(directory, file.name), file.bytes, { flag: 'wx' })
  }
  appendFileSync(
    z.string().parse(process.env.GITHUB_OUTPUT),
    `digest=${bundleDigest(files)}\n`,
  )
}
