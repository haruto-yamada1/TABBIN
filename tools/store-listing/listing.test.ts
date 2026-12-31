import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createStoreListingTabs, STORE_LISTING_LOCALES } from './fixture'

const listingRoot = path.resolve('docs', 'store-listing')
const SUMMARY_LIMIT = 132
const PNG_WIDTH_OFFSET = 16
const PNG_HEIGHT_OFFSET = 20

const readCopy = (locale: string): string[] =>
  [
    ...readFileSync(path.join(listingRoot, `${locale}.md`), 'utf8').matchAll(
      /```text\n([\s\S]*?)\n```/g,
    ),
  ].map(([, text = '']) => text)

const listImages = (locale: string): string[] =>
  readdirSync(path.join(listingRoot, 'images', locale)).toSorted((a, b) =>
    a.localeCompare(b),
  )

describe('Chrome Web Store listing', () => {
  it.each(STORE_LISTING_LOCALES)(
    '%s copy has a plain summary within the store limit and a description',
    (locale) => {
      const [summary = '', description = '', ...rest] = readCopy(locale)
      expect(summary).not.toBe('')
      expect(summary).not.toContain('\n')
      expect(summary.length).toBeLessThanOrEqual(SUMMARY_LIMIT)
      expect(description).not.toBe('')
      expect(rest).toEqual([])
    },
  )

  it.each(STORE_LISTING_LOCALES)(
    '%s screenshots are 1280x800 PNG files and match the other locale',
    (locale) => {
      const images = listImages(locale)
      expect(images).toEqual(listImages('ja'))
      expect(images.length).toBeGreaterThanOrEqual(1)
      expect(images.length).toBeLessThanOrEqual(5)
      for (const image of images) {
        const png = readFileSync(
          path.join(listingRoot, 'images', locale, image),
        )
        expect(png.subarray(1, 4).toString('ascii')).toBe('PNG')
        expect([
          png.readUInt32BE(PNG_WIDTH_OFFSET),
          png.readUInt32BE(PNG_HEIGHT_OFFSET),
        ]).toEqual([1280, 800])
      }
    },
  )

  it('uses only reserved fictional domains', () => {
    for (const locale of STORE_LISTING_LOCALES) {
      for (const { url } of createStoreListingTabs(locale)) {
        expect(new URL(url).hostname).toMatch(/\.example$/)
      }
    }
  })
})
