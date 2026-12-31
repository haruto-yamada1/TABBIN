import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import { readZipManifest } from './zipManifest'

const manifest = strToU8('{"version":"2.1.0"}')

describe('readZipManifest', () => {
  it.each([0, 9] as const)('reads compression level %i', (level) => {
    const zip = zipSync(
      {
        'background.js': strToU8('x'.repeat(5000)),
        'manifest.json': manifest,
        'nested/manifest.json': strToU8('{"version":"9.9.9"}'),
      },
      { comment: 'archive comment', level },
    )
    expect(readZipManifest(zip)).toEqual({ version: '2.1.0' })
  })

  it('rejects a missing manifest', () => {
    expect(() =>
      readZipManifest(zipSync({ 'nested/manifest.json': manifest })),
    ).toThrow('ちょうど1個')
  })

  it('rejects duplicate manifests', () => {
    const zip = Buffer.from(
      zipSync({ 'manifest.json': manifest, 'manifest.jsox': manifest }),
    )
    for (
      let index = zip.indexOf('manifest.jsox');
      index !== -1;
      index = zip.indexOf('manifest.jsox')
    ) {
      zip.write('manifest.json', index)
    }
    expect(() => readZipManifest(zip)).toThrow('ちょうど1個')
  })

  it.each([
    ['empty', new Uint8Array()],
    ['not a ZIP', strToU8('not a zip'.repeat(10))],
    ['truncated', zipSync({ 'manifest.json': manifest }).slice(0, -5)],
  ])('rejects %s input', (_label, bytes) => {
    expect(() => readZipManifest(bytes)).toThrow('終端')
  })

  it('rejects an oversized manifest', () => {
    const zip = zipSync({ 'manifest.json': strToU8(' '.repeat(2_000_000)) })
    expect(() => readZipManifest(zip)).toThrow(RangeError)
  })
})
