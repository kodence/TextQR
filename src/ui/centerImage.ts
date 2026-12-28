import type { CenterImage } from '../core'

/** Longest side kept. More than the center can show, even in the largest PNG. */
const MAX_SIDE = 1024

/**
 * Reads an image file for the middle of a code. It is redrawn as a PNG of
 * limited size, so a large photo does not end up whole inside a downloaded SVG.
 */
export async function loadCenterImage(file: File): Promise<CenterImage> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    // An SVG file without a size of its own reports 0 in some browsers.
    const naturalWidth = img.naturalWidth || MAX_SIDE
    const naturalHeight = img.naturalHeight || MAX_SIDE
    const longest = Math.max(naturalWidth, naturalHeight)
    // Vector images scale without loss, so draw them at full size.
    const scale = file.type === 'image/svg+xml' ? MAX_SIDE / longest : Math.min(1, MAX_SIDE / longest)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(naturalHeight * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('No canvas')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return { source: canvas, src: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height }
  } catch (err) {
    throw new Error('Could not read that image. Try a PNG, JPEG, WebP, or SVG file.', { cause: err })
  } finally {
    URL.revokeObjectURL(url)
  }
}
