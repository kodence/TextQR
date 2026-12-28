import { describe, expect, it } from 'vitest'
import { CAPACITY, checkCapacity, effectiveWidth, encodeToPngDataUrl, encodeToSvg, EncodeError, MIN_MODULE_PX, moduleCount } from '../src/core'

describe('checkCapacity', () => {
  it('counts UTF-8 bytes, not characters', () => {
    const c = checkCapacity('h\u00e9llo \u{1F389}', 'M')
    expect(c.chars).toBe(7)
    expect(c.bytes).toBe(11)
    expect(c.ok).toBe(true)
  })

  it('flags text over the byte limit', () => {
    const c = checkCapacity('a'.repeat(3000), 'L')
    expect(c.ok).toBe(false)
    expect(c.over).toBe(47)
  })

  // The encoder is the judge: what we allow must encode, and one more must not.
  const LEVELS = ['L', 'M', 'Q', 'H'] as const
  it.each(LEVELS)('matches the encoder exactly at level %s', (level) => {
    for (const [unit, char] of [['digits', '7'], ['characters', 'A'], ['bytes', 'a']] as const) {
      const full = char.repeat(CAPACITY[unit][level])
      expect(checkCapacity(full, level)).toMatchObject({ unit, used: full.length, ok: true, over: 0 })
      expect(moduleCount(full, level)).toBe(177)
      expect(checkCapacity(full + char, level)).toMatchObject({ unit, ok: false, over: 1 })
      expect(() => moduleCount(full + char, level)).toThrow()
    }
  })

  it.each(LEVELS)('matches the encoder for digits inside other text at level %s', (level) => {
    for (const prefix of ['id=', 'ID:', 'https://example.com/?ID=ABC-', '\u4e2d\u6587 ']) {
      // Bisect for the most digits we allow after the prefix.
      let n = 0
      let tooMany = CAPACITY.digits[level] + 1
      while (tooMany - n > 1) {
        const mid = (n + tooMany) >> 1
        if (checkCapacity(prefix + '7'.repeat(mid), level).ok) n = mid
        else tooMany = mid
      }
      expect(n).toBeGreaterThan(CAPACITY.bytes[level])
      expect(moduleCount(prefix + '7'.repeat(n), level)).toBe(177)
      expect(() => moduleCount(prefix + '7'.repeat(n + 1), level)).toThrow()
    }
  })

  it('handles empty text', () => {
    expect(checkCapacity('', 'M')).toMatchObject({ bytes: 0, chars: 0, used: 0, ok: true })
  })
})

describe('encode', () => {
  it('produces a PNG data URL', async () => {
    const url = await encodeToPngDataUrl('hello')
    expect(url.startsWith('data:image/png;base64,')).toBe(true)
  })

  it('produces an SVG document', async () => {
    const svg = await encodeToSvg('https://example.com')
    expect(svg).toContain('<svg')
  })

  it('rejects empty input', async () => {
    await expect(encodeToSvg('')).rejects.toBeInstanceOf(EncodeError)
  })

  it('rejects text that is too long', async () => {
    await expect(encodeToSvg('x'.repeat(3000))).rejects.toThrow(/too long/i)
  })
})

describe('effectiveWidth', () => {
  it('keeps the requested width for small codes', () => {
    expect(moduleCount('hello')).toBe(21)
    expect(effectiveWidth('hello', { width: 320, margin: 4 })).toBe(320)
  })

  it('grows the width so large codes stay readable', () => {
    const text = 'a'.repeat(2331)
    expect(moduleCount(text, 'M')).toBe(177)
    expect(effectiveWidth(text, { width: 320, margin: 4, errorCorrectionLevel: 'M' })).toBe((177 + 8) * MIN_MODULE_PX)
  })
})
