// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const encodeToCanvas = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => {}))
vi.mock('../src/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core')>()),
  encodeToCanvas,
}))

import EncodePanel from '../src/ui/EncodePanel'

/** Options passed to the most recent preview render. */
const lastOptions = () => encodeToCanvas.mock.lastCall?.[2]

beforeEach(() => {
  // jsdom has no canvas; the panel only clears it, which it already treats as optional.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  encodeToCanvas.mockClear()
})

async function setup(label: RegExp) {
  const user = userEvent.setup()
  render(<EncodePanel />)
  await user.type(screen.getByLabelText('Text'), 'hello')
  return { user, box: screen.getByLabelText<HTMLInputElement>(label) }
}

describe('Size box', () => {
  it('keeps what is typed and renders at that size', async () => {
    const { user, box } = await setup(/size/i)
    await user.clear(box)
    await user.type(box, '512')
    expect(box.value).toBe('512')
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ width: 512 }))
  })

  it.each([
    ['5', '64'],
    ['5000', '2048'],
  ])('moves %s into range on leaving the box', async (typed, expected) => {
    const { user, box } = await setup(/size/i)
    await user.clear(box)
    await user.type(box, typed)
    expect(box.value).toBe(typed)
    await user.tab()
    expect(box.value).toBe(expected)
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ width: Number(expected) }))
  })

  it('goes back to the last size when left empty', async () => {
    const { user, box } = await setup(/size/i)
    await user.clear(box)
    expect(box.value).toBe('')
    await user.tab()
    expect(box.value).toBe('320')
  })
})

describe('capacity line', () => {
  it('counts digits against the digit limit and allows more than the byte limit', async () => {
    const { user } = await setup(/size/i)
    const textarea = screen.getByLabelText('Text')
    await user.clear(textarea)
    await user.click(textarea)
    await user.paste('1'.repeat(5596))
    expect(screen.getByText('5596 / 5596 digits')).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download PNG' }).disabled).toBe(false)
    await user.paste('1')
    expect(screen.getByText(/5597 \/ 5596 digits\. 1 over/)).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download PNG' }).disabled).toBe(true)
  })
})
