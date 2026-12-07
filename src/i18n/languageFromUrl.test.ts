import { describe, expect, it } from 'vitest'
import { languageFromUrl } from '.'

describe('language a link opens in', () => {
  it('opens a source link in the language it names', () => {
    expect(languageFromUrl('/survey', '?entry=qr&src=cwi&lang=en')).toBe('en')
    expect(languageFromUrl('/survey', '?entry=qr&src=cwi&q=2026Q3&lang=en')).toBe('en')
    expect(languageFromUrl('/survey', '?src=cwi&lang=EN')).toBe('en')
    expect(languageFromUrl('/survey', '?entry=qr&src=cwi&lang=vi')).toBe('vi')
  })

  it('opens a source link without lang in Vietnamese (the QR codes already printed)', () => {
    expect(languageFromUrl('/survey', '?entry=qr&src=cwi')).toBe('vi')
    expect(languageFromUrl('/survey', '?src=cwi')).toBe('vi')
    expect(languageFromUrl('/survey', '?entry=qr&src=cwi&q=2026Q3')).toBe('vi')
    expect(languageFromUrl('/survey', '?entry=qr')).toBe('vi')
    expect(languageFromUrl('/survey', '?src=cwi&lang=fr')).toBe('vi')
  })

  it('opens a CEO Roundtable link in the language it names, else in Vietnamese', () => {
    expect(languageFromUrl('/', '?register=roundtable&src=cwi&lang=en')).toBe('en')
    expect(languageFromUrl('/', '?register=roundtable&lang=en')).toBe('en')
    expect(languageFromUrl('/', '?register=roundtable&src=cwi')).toBe('vi')
    // The general link shared before it had a Vietnamese and an English one.
    expect(languageFromUrl('/', '?register=roundtable')).toBe('vi')
  })

  it('keeps the choice made on this browser for other links', () => {
    expect(languageFromUrl('/survey', '')).toBeNull()
    expect(languageFromUrl('/survey', '?src=')).toBeNull()
    expect(languageFromUrl('/', '?src=cwi')).toBeNull()
    expect(languageFromUrl('/', '?register=webinar')).toBeNull()
    expect(languageFromUrl('/tin-tuc', '?register=roundtable')).toBeNull()
    expect(languageFromUrl('/tin-tuc', '')).toBeNull()
    expect(languageFromUrl('/tin-tuc', '?lang=en')).toBe('en')
  })
})
