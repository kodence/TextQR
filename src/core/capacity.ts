export type ErrorCorrectionLevel = 'L' | 'M' | 'Q' | 'H'

/**
 * How a QR code packs text. Digits alone take the least room, then digits with
 * capital letters and a few symbols; anything else is stored as UTF-8 bytes.
 */
export type CapacityUnit = 'digits' | 'characters' | 'bytes'

/** What a version-40 (largest) QR code holds, per kind of text and EC level. */
export const CAPACITY: Record<CapacityUnit, Record<ErrorCorrectionLevel, number>> = {
  digits: { L: 7089, M: 5596, Q: 3993, H: 3057 },
  characters: { L: 4296, M: 3391, Q: 2420, H: 1852 },
  bytes: { L: 2953, M: 2331, Q: 1663, H: 1273 },
}

export interface CapacityCheck {
  /** UTF-8 size of the text. */
  bytes: number
  chars: number
  /** What `used`, `limit` and `over` count. */
  unit: CapacityUnit
  /**
   * Room the text takes in the code. In bytes this can be less than `bytes`,
   * because runs of digits or capitals inside other text are packed tighter.
   */
  used: number
  limit: number
  ok: boolean
  /** Units over the limit; 0 when within capacity. */
  over: number
}

const encoder = new TextEncoder()

export function utf8ByteLength(text: string): number {
  return encoder.encode(text).length
}

function codePointByteLength(codePoint: number): number {
  if (codePoint < 0x80) return 1
  if (codePoint < 0x800) return 2
  return codePoint < 0x10000 ? 3 : 4
}

// Segment headers in a version 27-40 code: 4 mode bits plus the character count.
const BYTE_HEADER = 4 + 16
const ALPHANUMERIC_HEADER = 4 + 13
const NUMERIC_HEADER = 4 + 14

/**
 * Bits that `text` takes in a large QR code when split into the best mix of
 * byte, alphanumeric and numeric segments, as the encoder does.
 */
function packedBits(text: string): number {
  // Cheapest cost so far, in sixths of a bit, ending in each mode. Sixths keep
  // the per-character costs whole: 8, 11/2 and 10/3 bits.
  const roundUp = (cost: number) => Math.ceil(cost / 6) * 6
  let byte = 0
  let alphanumeric = Infinity
  let numeric = Infinity
  let first = true
  for (const char of text) {
    const done = first ? 0 : Math.min(byte, roundUp(alphanumeric), roundUp(numeric))
    const stay = (cost: number, header: number) => Math.min(first ? Infinity : cost, done + header * 6)
    const nextByte = stay(byte, BYTE_HEADER) + codePointByteLength(char.codePointAt(0)!) * 48
    const nextAlphanumeric = /[0-9A-Z $%*+\-./:]/.test(char) ? stay(alphanumeric, ALPHANUMERIC_HEADER) + 33 : Infinity
    const nextNumeric = /[0-9]/.test(char) ? stay(numeric, NUMERIC_HEADER) + 20 : Infinity
    byte = nextByte
    alphanumeric = nextAlphanumeric
    numeric = nextNumeric
    first = false
  }
  return Math.min(byte, roundUp(alphanumeric), roundUp(numeric)) / 6
}

function measure(text: string, chars: number): Pick<CapacityCheck, 'unit' | 'used'> {
  if (/^[0-9]+$/.test(text)) return { unit: 'digits', used: chars }
  const bits = packedBits(text)
  // Long digit runs among the capitals pack tighter than this; count those as mixed text.
  const oneSegment = ALPHANUMERIC_HEADER + Math.ceil((chars * 11) / 2)
  if (/^[0-9A-Z $%*+\-./:]+$/.test(text) && bits === oneSegment) return { unit: 'characters', used: chars }
  // A code holds a whole number of bytes, so the 20-bit byte header leaves 4 bits
  // that byte text cannot use but tighter-packed segments can. Text that is all
  // byte mode comes out as exactly its UTF-8 length.
  return { unit: 'bytes', used: Math.max(0, Math.ceil((bits - BYTE_HEADER - 4) / 8)) }
}

/**
 * Checks whether `text` fits in a QR code at the given EC level, using the
 * limit for the kind of text it is.
 */
export function checkCapacity(text: string, level: ErrorCorrectionLevel): CapacityCheck {
  const chars = [...text].length
  const { unit, used } = measure(text, chars)
  const limit = CAPACITY[unit][level]
  const over = Math.max(0, used - limit)
  return { bytes: utf8ByteLength(text), chars, unit, used, limit, ok: over === 0, over }
}
