import type { QRCode } from 'qrcode'
import errorCorrection from 'qrcode/lib/core/error-correction-code.js'

/** An image ready to draw: `source` for canvas output, `src` (a data URL) for SVG output. */
export interface CenterImage {
  source: CanvasImageSource
  src: string
  width: number
  height: number
}

export type CenterSize = 'small' | 'medium' | 'large'

/** What to show in the middle of the code. It covers modules, which error correction restores. */
export type CenterContent = { size: CenterSize } & (
  | { kind: 'text'; text: string }
  | { kind: 'image'; image: CenterImage }
)

/** A rectangle in modules, relative to the top-left module of the code (margin excluded). */
export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Smallest QR version used with a center. Below it, a code has so few modules
 * that almost nothing can be covered, even at level H.
 */
export const MIN_CENTER_VERSION = 4

/**
 * How much of the error correction the center may use up, measured on the block
 * it hits hardest. The rest is left for dirt, glare and blur.
 */
const SIZE_SHARE: Record<CenterSize, number> = { small: 0.25, medium: 0.45, large: 0.65 }

/** Clear space between the content and the surrounding modules, on every side. */
const PADDING = 0.5

/** Finder patterns with their separators and format bits; the center must stay between them. */
const FINDER_ZONE = 9

const FONT_FAMILY = 'Arial, Helvetica, sans-serif'
/** Height reserved per em, so that descenders and accents stay inside the box. */
const LINE_HEIGHT = 1.15
/** Distance from the middle of capital letters down to the baseline, in em. */
const BASELINE_SHIFT = 0.36

/**
 * Which codeword each module belongs to (-1 for fixed patterns), walking the
 * code the way readers do: two columns at a time, up and down, from the right.
 */
function codewordMap({ size, reservedBit }: QRCode['modules']): Int32Array {
  const map = new Int32Array(size * size).fill(-1)
  let bit = 0
  let upwards = true
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right-- // The vertical timing pattern has this column to itself.
    for (let step = 0; step < size; step++) {
      const row = upwards ? size - 1 - step : step
      for (const col of [right, right - 1]) {
        const i = row * size + col
        if (!reservedBit[i]) map[i] = bit++ >> 3
      }
    }
    upwards = !upwards
  }
  return map
}

/** The error correction blocks: which one a codeword is in, and how many wrong codewords each can fix. */
function blocks(qr: QRCode, codewords: number) {
  const count = errorCorrection.getBlocksCount(qr.version, qr.errorCorrectionLevel)
  const ecTotal = errorCorrection.getTotalCodewordsCount(qr.version, qr.errorCorrectionLevel)
  const dataTotal = codewords - ecTotal
  // Codewords are dealt out to the blocks in turn. Later blocks can hold one more
  // data codeword, and those extra ones come after all the others.
  const shortLength = Math.floor(dataTotal / count)
  const shortBlocks = count - (dataTotal % count)
  const blockOf = (codeword: number) => {
    if (codeword >= dataTotal) return (codeword - dataTotal) % count
    const extra = codeword - shortLength * count
    return extra < 0 ? codeword % count : shortBlocks + extra
  }
  return { count, blockOf, correctable: Math.floor(ecTotal / count / 2) }
}

/**
 * The box to clear for content of the given aspect ratio (width / height): the
 * one that shows the content largest without covering more than is safe.
 */
export function centerBox(qr: QRCode, size: CenterSize, aspect: number): Box {
  const modules = qr.modules.size
  const map = codewordMap(qr.modules)
  // The few bits left over at the end of some codes do not make a whole codeword.
  const codewordTotal = Math.floor(map.filter((c) => c >= 0).length / 8)
  const { count, blockOf, correctable } = blocks(qr, codewordTotal)
  const allowed = correctable * SIZE_SHARE[size]
  const max = modules - 2 * FINDER_ZONE
  const middle = (modules - 1) / 2
  let best = { width: 3, height: 3 }
  let bestScale = 0
  // Codes have an odd number of modules, so only odd boxes sit exactly in the middle.
  for (let height = 3; height <= max; height += 2) {
    // Widen the box from the middle column outwards until some block has lost too much.
    const covered = new Set<number>()
    const lost = new Array<number>(count).fill(0)
    let safe = true
    const cover = (col: number) => {
      for (let row = middle - (height - 1) / 2; row <= middle + (height - 1) / 2; row++) {
        const codeword = map[row * modules + col]
        if (codeword < 0 || codeword >= codewordTotal || covered.has(codeword)) continue
        covered.add(codeword)
        if (++lost[blockOf(codeword)] > allowed) safe = false
      }
    }
    cover(middle)
    for (let width = 3; width <= max; width += 2) {
      cover(middle - (width - 1) / 2)
      cover(middle + (width - 1) / 2)
      if (!safe) break
      const scale = Math.min((width - 2 * PADDING) / aspect, height - 2 * PADDING)
      if (scale > bestScale) {
        best = { width, height }
        bestScale = scale
      }
    }
  }
  return { ...best, x: (modules - best.width) / 2, y: (modules - best.height) / 2 }
}

/** Width of `text` at a font size of 1. Estimated where there is no canvas to measure with. */
function textWidth(text: string): number {
  const ctx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  if (!ctx) return [...text].reduce((sum, c) => sum + (c.codePointAt(0)! < 0x1100 ? 0.65 : 1.1), 0)
  ctx.font = `bold 100px ${FONT_FAMILY}`
  return ctx.measureText(text).width / 100
}

/** False when there is nothing to show, such as text that is still blank. */
export function hasCenter(center: CenterContent | undefined): center is CenterContent {
  return center !== undefined && (center.kind === 'image' || center.text.trim() !== '')
}

interface Layout {
  box: Box
  /** The content itself, centered inside `box`. */
  content: Box
  text?: { value: string; fontSize: number; baseline: number }
}

function layout(center: CenterContent, qr: QRCode): Layout {
  const modules = qr.modules.size
  const value = center.kind === 'text' ? center.text.trim() : ''
  const natural =
    center.kind === 'text'
      ? { width: textWidth(value), height: LINE_HEIGHT }
      : { width: center.image.width, height: center.image.height }
  const box = centerBox(qr, center.size, natural.width / natural.height)
  const scale = Math.min((box.width - 2 * PADDING) / natural.width, (box.height - 2 * PADDING) / natural.height)
  const width = natural.width * scale
  const height = natural.height * scale
  const content = { x: (modules - width) / 2, y: (modules - height) / 2, width, height }
  if (center.kind === 'image') return { box, content }
  return { box, content, text: { value, fontSize: scale, baseline: modules / 2 + BASELINE_SHIFT * scale } }
}

export interface CenterTarget {
  qr: QRCode
  margin: number
  color: { dark: string; light: string }
}

/** Draws the center over a code that is already on the canvas. */
export function drawCenter(canvas: HTMLCanvasElement, center: CenterContent, target: CenterTarget): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { box, content, text } = layout(center, target.qr)
  const modules = target.qr.modules.size
  const scale = canvas.width / (modules + 2 * target.margin)
  const px = (module: number) => (module + target.margin) * scale

  // Whole pixels, so that no half-covered modules show along the edge.
  const left = Math.floor(px(box.x))
  const top = Math.floor(px(box.y))
  ctx.fillStyle = target.color.light
  ctx.fillRect(left, top, Math.ceil(px(box.x + box.width)) - left, Math.ceil(px(box.y + box.height)) - top)

  if (center.kind === 'image') {
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(center.image.source, px(content.x), px(content.y), content.width * scale, content.height * scale)
  } else if (text) {
    ctx.fillStyle = target.color.dark
    ctx.font = `bold ${text.fontSize * scale}px ${FONT_FAMILY}`
    ctx.textAlign = 'center'
    ctx.fillText(text.value, px(modules / 2), px(text.baseline), content.width * scale)
  }
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Adds the center to an SVG code whose viewBox is in modules, margin included. */
export function addCenterToSvg(svg: string, center: CenterContent, target: CenterTarget): string {
  const { box, content, text } = layout(center, target.qr)
  const modules = target.qr.modules.size
  const n = (v: number) => String(Number((v + target.margin).toFixed(3)))
  const len = (v: number) => String(Number(v.toFixed(3)))
  const rect = `<rect x="${n(box.x)}" y="${n(box.y)}" width="${box.width}" height="${box.height}" fill="${escapeXml(target.color.light)}"/>`
  const body =
    center.kind === 'image'
      ? `<image x="${n(content.x)}" y="${n(content.y)}" width="${len(content.width)}" height="${len(content.height)}" href="${escapeXml(center.image.src)}"/>`
      : // textLength keeps the text inside the box where the viewer has other fonts.
        `<text x="${n(modules / 2)}" y="${n(text!.baseline)}" font-family="${FONT_FAMILY}" font-weight="bold" font-size="${len(text!.fontSize)}" text-anchor="middle" textLength="${len(content.width)}" lengthAdjust="spacingAndGlyphs" fill="${escapeXml(target.color.dark)}">${escapeXml(text!.value)}</text>`
  const end = svg.lastIndexOf('</svg>')
  return `${svg.slice(0, end)}${rect}${body}${svg.slice(end)}`
}
