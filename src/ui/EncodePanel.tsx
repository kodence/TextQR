import { useEffect, useMemo, useRef, useState } from 'react'
import {
  checkCapacity,
  DEFAULT_ENCODE_OPTIONS,
  encodeToCanvas,
  encodeToPngDataUrl,
  encodeToSvg,
  type CenterContent,
  type CenterImage,
  type CenterSize,
  type EncodeOptions,
  type ErrorCorrectionLevel,
} from '../core'
import { loadCenterImage } from './centerImage'
import NumberField from './NumberField'

const EC_LEVELS: { value: ErrorCorrectionLevel; label: string }[] = [
  { value: 'L', label: 'L (7% recovery)' },
  { value: 'M', label: 'M (15% recovery)' },
  { value: 'Q', label: 'Q (25% recovery)' },
  { value: 'H', label: 'H (30% recovery)' },
]

type CenterKind = 'none' | CenterContent['kind']

/** Strongest level that still holds `text`, or null when none does. */
function strongestLevel(text: string): ErrorCorrectionLevel | null {
  return (['H', 'Q', 'M', 'L'] as const).find((level) => checkCapacity(text, level).ok) ?? null
}

function download(filename: string, href: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = filename
  a.click()
}

export default function EncodePanel() {
  const [text, setText] = useState('')
  const [baseOpts, setOpts] = useState<EncodeOptions>(DEFAULT_ENCODE_OPTIONS)
  const [centerKind, setCenterKind] = useState<CenterKind>('none')
  const [centerSize, setCenterSize] = useState<CenterSize>('large')
  const [centerText, setCenterText] = useState('')
  const [centerImage, setCenterImage] = useState<CenterImage | null>(null)
  const [centerError, setCenterError] = useState<string | null>(null)
  /** Level to go back to when the center is removed. */
  const levelBeforeCenter = useRef(DEFAULT_ENCODE_OPTIONS.errorCorrectionLevel)
  const imageRequest = useRef(0)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const canCopyImage = typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function'

  const opts = useMemo<EncodeOptions>(() => {
    if (centerKind === 'text') return { ...baseOpts, center: { kind: 'text', text: centerText, size: centerSize } }
    if (centerKind === 'image' && centerImage) {
      return { ...baseOpts, center: { kind: 'image', image: centerImage, size: centerSize } }
    }
    return baseOpts
  }, [baseOpts, centerKind, centerSize, centerText, centerImage])

  const capacity = checkCapacity(text, opts.errorCorrectionLevel)
  const canRender = text.length > 0 && capacity.ok

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    if (!canRender) {
      canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
      setError(null)
      return
    }
    let cancelled = false
    const t = setTimeout(() => {
      encodeToCanvas(canvas, text, opts)
        .then(() => !cancelled && setError(null))
        .catch((e: Error) => !cancelled && setError(e.message))
    }, 120)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [text, opts, canRender])

  const update = <K extends keyof EncodeOptions>(key: K, value: EncodeOptions[K]) =>
    setOpts((o) => ({ ...o, [key]: value }))

  const onCenterKind = (kind: CenterKind) => {
    if (centerKind === 'none' && kind !== 'none') {
      // The center hides part of the code, so start from the strongest error correction.
      levelBeforeCenter.current = baseOpts.errorCorrectionLevel
      update('errorCorrectionLevel', strongestLevel(text) ?? baseOpts.errorCorrectionLevel)
    } else if (centerKind !== 'none' && kind === 'none') {
      update('errorCorrectionLevel', levelBeforeCenter.current)
    }
    setCenterKind(kind)
    setCenterError(null)
  }

  const onCenterFile = async (file: File | undefined) => {
    // The newest choice wins, however long an earlier image takes to load.
    const request = ++imageRequest.current
    setCenterError(null)
    setCenterImage(null)
    if (!file) return
    try {
      const image = await loadCenterImage(file)
      if (request === imageRequest.current) setCenterImage(image)
    } catch (e) {
      if (request === imageRequest.current) setCenterError((e as Error).message)
    }
  }

  const onDownloadPng = async () => {
    try {
      download('qr.png', await encodeToPngDataUrl(text, opts))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const onCopyPng = async () => {
    try {
      // Pass a promise so Safari accepts the write inside the click gesture.
      const blob = encodeToPngDataUrl(text, opts)
        .then((url) => fetch(url))
        .then((r) => r.blob())
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch (e) {
      setError(`Could not copy the image: ${(e as Error).message}`)
    }
  }

  const onDownloadSvg = async () => {
    try {
      const svg = await encodeToSvg(text, opts)
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
      download('qr.svg', url)
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <section className="panel encode-panel">
      <div className="encode-input">
        <label htmlFor="qr-text">Text</label>
        <textarea
          id="qr-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type or paste text, a URL, or anything else"
          rows={8}
          autoFocus
        />
        <div className={capacity.ok ? 'capacity' : 'capacity capacity-over'} aria-live="polite">
          {capacity.unit === 'bytes' && `${capacity.chars} chars, `}
          {`${capacity.used} / ${capacity.limit} ${capacity.unit}`}
          {!capacity.ok && `. ${capacity.over} over: shorten the text or lower the error-correction level.`}
        </div>

        <fieldset className="options">
          <legend>Options</legend>
          <label>
            Error correction
            <select
              value={opts.errorCorrectionLevel}
              onChange={(e) => update('errorCorrectionLevel', e.target.value as ErrorCorrectionLevel)}
            >
              {EC_LEVELS.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Size (px)
            <NumberField min={64} max={2048} step={32} value={opts.width} onChange={(v) => update('width', v)} />
          </label>
          <label>
            Margin (modules)
            <NumberField min={0} max={16} value={opts.margin} onChange={(v) => update('margin', v)} />
          </label>
          <label>
            Foreground
            <input
              type="color"
              value={opts.color.dark}
              onChange={(e) => update('color', { ...opts.color, dark: e.target.value })}
            />
          </label>
          <label>
            Background
            <input
              type="color"
              value={opts.color.light}
              onChange={(e) => update('color', { ...opts.color, light: e.target.value })}
            />
          </label>
        </fieldset>

        <fieldset className="options">
          <legend>Center</legend>
          <label>
            Show in the middle
            <select value={centerKind} onChange={(e) => onCenterKind(e.target.value as CenterKind)}>
              <option value="none">Nothing</option>
              <option value="image">Image</option>
              <option value="text">Text</option>
            </select>
          </label>
          {centerKind !== 'none' && (
            <>
              <label>
                Center size
                <select value={centerSize} onChange={(e) => setCenterSize(e.target.value as CenterSize)}>
                  <option value="small">Small</option>
                  <option value="medium">Medium</option>
                  <option value="large">Large</option>
                </select>
              </label>
              {centerKind === 'image' ? (
                <label className="options-wide">
                  Image file
                  <input type="file" accept="image/*" onChange={(e) => onCenterFile(e.target.files?.[0])} />
                </label>
              ) : (
                <label className="options-wide">
                  Center text
                  <input
                    type="text"
                    value={centerText}
                    maxLength={30}
                    placeholder="A short name or word"
                    onChange={(e) => setCenterText(e.target.value)}
                  />
                </label>
              )}
              {centerError && (
                <p className="error options-wide" role="alert">
                  {centerError}
                </p>
              )}
              <p className="options-hint options-wide">
                The center covers part of the code. Higher error correction leaves room for a larger one.
              </p>
            </>
          )}
        </fieldset>
      </div>

      <div className="encode-output">
        <div className="preview" aria-label="QR code preview">
          <canvas ref={canvasRef} hidden={!canRender} />
          {!canRender && <span className="preview-empty">{text ? 'Too long to encode' : 'Preview appears here'}</span>}
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button onClick={onDownloadPng} disabled={!canRender}>
            Download PNG
          </button>
          <button onClick={onDownloadSvg} disabled={!canRender}>
            Download SVG
          </button>
          {canCopyImage && (
            <button onClick={onCopyPng} disabled={!canRender}>
              {copied ? 'Copied' : 'Copy PNG'}
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
