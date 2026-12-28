import { useState, type KeyboardEvent } from 'react'

interface Props {
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
}

/**
 * Number input that leaves the text alone while it is being typed. A value in
 * range applies at once; anything else is settled on Enter or on leaving the box.
 */
export default function NumberField({ value, min, max, step, onChange }: Props) {
  // What the user is typing, or null when the box simply shows `value`.
  const [draft, setDraft] = useState<string | null>(null)

  const onType = (text: string) => {
    setDraft(text)
    const n = Number(text)
    if (text !== '' && n >= min && n <= max) onChange(n)
  }

  const settle = () => {
    if (draft === null) return
    // Empty (or not a number, which browsers report as empty) keeps the last value.
    if (draft !== '') onChange(Math.max(min, Math.min(max, Number(draft))))
    setDraft(null)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') settle()
  }

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft ?? value}
      onChange={(e) => onType(e.target.value)}
      onBlur={settle}
      onKeyDown={onKeyDown}
    />
  )
}
