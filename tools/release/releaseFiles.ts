import { createHash } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { readRecord, readString } from './githubRelease'

export type Target = { sha: string; version: string }
export type ReleaseFile = { name: string; bytes: Buffer; sha256: string }

export const hash = (bytes: Uint8Array | string): string =>
  createHash('sha256').update(bytes).digest('hex')

export const releaseTarget = (sha: unknown): Target => {
  const pkg = readRecord(
    JSON.parse(readFileSync('package.json', 'utf8')),
    'package.json',
  )
  if (pkg.name !== 'tabbin') {
    throw new Error('package.json name が不正です。')
  }
  return {
    sha: readString(sha, /^[a-f0-9]{40}$/u, 'Release commit'),
    version: readString(
      pkg.version,
      /^\d+\.\d+\.\d+$/u,
      'package.json version',
    ),
  }
}

// verify:third-party-license-zips は現行の Firefox sources ZIP も必須とする。
export const releaseFiles = (
  version: string,
  read: (name: string) => Buffer | undefined,
): ReleaseFile[] => {
  readString(version, /^\d+\.\d+\.\d+$/u, 'version')
  return [
    'chrome.zip',
    'firefox.zip',
    'sources.zip',
    'sbom.cdx.json',
    'build-metadata.json',
  ].map((suffix) => {
    const name = `tabbin-${version}-${suffix}`
    const bytes = read(name)
    if (!bytes?.length) {
      throw new Error(`${name} が空か存在しません。`)
    }
    return { name, bytes, sha256: hash(bytes) }
  })
}

export const readBundle = (directory: string, version: string): ReleaseFile[] =>
  releaseFiles(version, (name) => {
    const file = join(directory, name)
    if (!lstatSync(file).isFile()) {
      throw new Error(`${name} は通常ファイルではありません。`)
    }
    return readFileSync(file)
  })

// Actions artifact 本体とは別経路の job output で、名前と内容を固定する。
export const bundleDigest = (files: ReleaseFile[]): string =>
  hash(JSON.stringify(files.map(({ name, sha256 }) => [name, sha256])))
