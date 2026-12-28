import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import QRCode from 'qrcode'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  centerBox,
  configureDecoder,
  decodeImage,
  encodeToPngDataUrl,
  encodeToSvg,
  moduleCount,
  type CenterContent,
  type ErrorCorrectionLevel,
} from '../src/core'

const require = createRequire(import.meta.url)

beforeAll(() => {
  const wasm = new Uint8Array(readFileSync(require.resolve('zxing-wasm/reader/zxing_reader.wasm')))
  configureDecoder({ wasmBinary: wasm.buffer })
})

const LEVELS: ErrorCorrectionLevel[] = ['L', 'M', 'Q', 'H']
const label = (text: string): CenterContent => ({ kind: 'text', text, size: 'large' })

/** Decodes the code with the box painted over in one colour. */
async function decodeCovered(qr: QRCode.QRCode, aspect: number, fill: 0 | 255) {
  const { size, data } = qr.modules
  const box = centerBox(qr, 'large', aspect)
  const px = 3
  const side = (size + 8) * px
  const image = new Uint8ClampedArray(side * side * 4).fill(255)
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const col = Math.floor(x / px) - 4
      const row = Math.floor(y / px) - 4
      if (col < 0 || row < 0 || col >= size || row >= size) continue
      const covered = col >= box.x && col < box.x + box.width && row >= box.y && row < box.y + box.height
      image.fill(covered ? fill : data[row * size + col] ? 0 : 255, (y * side + x) * 4, (y * side + x) * 4 + 3)
    }
  }
  const results = await decodeImage({ data: image, width: side, height: side } as ImageData)
  return results.map((r) => r.text)
}

describe('center box', () => {
  it.each(LEVELS)('leaves every code size readable at level %s', { timeout: 60_000 }, async (level) => {
    for (let version = 4; version <= 40; version++) {
      const text = `version ${version}`
      const qr = QRCode.create(text, { errorCorrectionLevel: level, version })
      for (const aspect of [0.4, 1, 3]) {
        for (const fill of [0, 255] as const) {
          expect(await decodeCovered(qr, aspect, fill), `${text}, aspect ${aspect}, fill ${fill}`).toEqual([text])
        }
      }
    }
  })

  it('is centered, follows the content shape, and grows with size and level', () => {
    const qr = (errorCorrectionLevel: ErrorCorrectionLevel) => QRCode.create('hello', { errorCorrectionLevel, version: 6 })
    const box = centerBox(qr('H'), 'large', 3)
    expect(box.x * 2 + box.width).toBe(41)
    expect(box.y * 2 + box.height).toBe(41)
    expect(box.width).toBeGreaterThan(box.height)
    expect(centerBox(qr('H'), 'small', 1).width).toBeLessThan(centerBox(qr('H'), 'large', 1).width)
    expect(centerBox(qr('L'), 'large', 1).width).toBeLessThan(centerBox(qr('H'), 'large', 1).width)
  })
})

describe('encoding with a center', () => {
  it('uses at least a version 4 code, and only when there is something to show', () => {
    expect(moduleCount('hi', 'H')).toBe(21)
    expect(moduleCount('hi', 'H', label('A'))).toBe(33)
    expect(moduleCount('hi', 'H', label('  '))).toBe(21)
  })

  it('puts escaped text in the SVG', async () => {
    const svg = await encodeToSvg('hi', { errorCorrectionLevel: 'H', center: label('<A&B>') })
    expect(svg).toContain('viewBox="0 0 41 41"')
    expect(svg).toMatch(/<rect [^>]+ fill="#ffffff"\/><text [^>]+>&lt;A&amp;B&gt;<\/text><\/svg>\s*$/)
  })

  it('embeds the image in the SVG, keeping its proportions', async () => {
    const image = { source: {} as CanvasImageSource, src: 'data:image/png;base64,AAAA', width: 200, height: 100 }
    const svg = await encodeToSvg('hi', { errorCorrectionLevel: 'H', center: { kind: 'image', image, size: 'large' } })
    const [, width, height] = /<image [^>]*width="([\d.]+)" height="([\d.]+)" href="data:image\/png;base64,AAAA"/.exec(svg)!
    expect(Number(width) / Number(height)).toBeCloseTo(2, 1)
  })

  it('leaves the SVG unchanged without a center', async () => {
    expect(await encodeToSvg('hi', { center: label('') })).toBe(await encodeToSvg('hi'))
  })

  it('says that a PNG with a center needs a browser', async () => {
    await expect(encodeToPngDataUrl('hi', { center: label('A') })).rejects.toThrow(/browser/)
  })
})
