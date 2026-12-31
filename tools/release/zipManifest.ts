import { inflateRawSync } from 'node:zlib'

const LOCAL_SIGNATURE = Buffer.from('PK\u0003\u0004').readUInt32LE()
const CENTRAL_SIGNATURE = Buffer.from('PK\u0001\u0002').readUInt32LE()
const END_SIGNATURE = Buffer.from('PK\u0005\u0006').readUInt32LE()
const LOCAL_HEADER_SIZE = 30
const CENTRAL_HEADER_SIZE = 46
const END_RECORD_SIZE = 22
const MAX_COMMENT_SIZE = 65_535
const MAX_MANIFEST_SIZE = 1_048_576
const MANIFEST_NAME = 'manifest.json'

type ManifestEntry = {
  readonly compressedSize: number
  readonly localOffset: number
  readonly method: number
}

const findEndRecord = (zip: Buffer): number => {
  const first = Math.max(0, zip.length - END_RECORD_SIZE - MAX_COMMENT_SIZE)
  for (
    let offset = zip.length - END_RECORD_SIZE;
    offset >= first;
    offset -= 1
  ) {
    if (
      zip.readUInt32LE(offset) === END_SIGNATURE &&
      offset + END_RECORD_SIZE + zip.readUInt16LE(offset + 20) === zip.length
    ) {
      return offset
    }
  }
  throw new Error('ZIP の終端が見つかりません。')
}

const findManifestEntry = (zip: Buffer): ManifestEntry => {
  const end = findEndRecord(zip)
  const count = zip.readUInt16LE(end + 10)
  let offset = zip.readUInt32LE(end + 16)
  const matches: ManifestEntry[] = []
  for (let index = 0; index < count; index += 1) {
    if (zip.readUInt32LE(offset) !== CENTRAL_SIGNATURE) {
      throw new Error('ZIP の目録が不正です。')
    }
    const nameEnd = offset + CENTRAL_HEADER_SIZE + zip.readUInt16LE(offset + 28)
    if (
      zip.toString('utf8', offset + CENTRAL_HEADER_SIZE, nameEnd) ===
      MANIFEST_NAME
    ) {
      matches.push({
        compressedSize: zip.readUInt32LE(offset + 20),
        localOffset: zip.readUInt32LE(offset + 42),
        method: zip.readUInt16LE(offset + 10),
      })
    }
    offset =
      nameEnd + zip.readUInt16LE(offset + 30) + zip.readUInt16LE(offset + 32)
  }
  const [entry] = matches
  // 同名の項目が複数あると、ストア側と別の内容を読むおそれがある。
  if (entry === undefined || matches.length !== 1) {
    throw new Error('ZIP には manifest.json がちょうど1個必要です。')
  }
  return entry
}

/**
 * 拡張 ZIP の直下にある manifest.json だけを、外部コマンドを使わずに読む。
 *
 * @example
 * const manifest = readZipManifest(await readFile('tabbin-2.1.0-chrome.zip'))
 */
export const readZipManifest = (bytes: Uint8Array): unknown => {
  const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const { compressedSize, localOffset, method } = findManifestEntry(zip)
  if (zip.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) {
    throw new Error('ZIP の manifest.json の位置が不正です。')
  }
  const start =
    localOffset +
    LOCAL_HEADER_SIZE +
    zip.readUInt16LE(localOffset + 26) +
    zip.readUInt16LE(localOffset + 28)
  const content = zip.subarray(start, start + compressedSize)
  if (content.length !== compressedSize || compressedSize > MAX_MANIFEST_SIZE) {
    throw new Error('ZIP の manifest.json の大きさが不正です。')
  }
  if (method !== 0 && method !== 8) {
    throw new Error('ZIP の manifest.json の圧縮方式に対応していません。')
  }
  const text =
    method === 0
      ? content
      : inflateRawSync(content, { maxOutputLength: MAX_MANIFEST_SIZE })
  return JSON.parse(text.toString('utf8'))
}
