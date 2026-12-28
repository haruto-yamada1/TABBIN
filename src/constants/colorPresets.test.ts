import { describe, expect, it } from 'vitest'

import {
  colorPresets,
  DARK_VIVID_COLORS,
  isColorPresetActive,
  resolveColorPresetPreview,
} from './colorPresets'

const darkVivid = colorPresets[1]
const standard = colorPresets[0]

describe('isColorPresetActive', () => {
  it('treats 6-digit hex colors as equal regardless of letter case', () => {
    const colors = { ...DARK_VIVID_COLORS, primary: '#7dd3fc' }

    expect(isColorPresetActive(darkVivid, colors, 'user')).toBe(true)
  })

  it('requires every preset key to match in the user theme', () => {
    expect(isColorPresetActive(darkVivid, DARK_VIVID_COLORS, 'user')).toBe(true)
    expect(
      isColorPresetActive(
        darkVivid,
        { ...DARK_VIVID_COLORS, primary: '#123456' },
        'user',
      ),
    ).toBe(false)
    expect(isColorPresetActive(darkVivid, DARK_VIVID_COLORS, 'dark')).toBe(
      false,
    )
    expect(
      isColorPresetActive(
        darkVivid,
        { primary: DARK_VIVID_COLORS.primary },
        'user',
      ),
    ).toBe(false)
  })

  it('selects standard only when no custom colors exist', () => {
    expect(isColorPresetActive(standard, {}, 'light')).toBe(true)
    expect(isColorPresetActive(standard, { primary: '#000000' }, 'user')).toBe(
      false,
    )
  })
})

describe('resolveColorPresetPreview', () => {
  it('uses the dark standard preview only when the system prefers dark', () => {
    expect(resolveColorPresetPreview(standard, false)).toBe(standard.preview)
    expect(resolveColorPresetPreview(standard, true)).toBe(standard.previewDark)
  })

  it('keeps fixed preset previews unchanged in both system schemes', () => {
    expect(resolveColorPresetPreview(darkVivid, true)).toBe(darkVivid.preview)
    expect(resolveColorPresetPreview(darkVivid, false)).toBe(darkVivid.preview)
  })
})
