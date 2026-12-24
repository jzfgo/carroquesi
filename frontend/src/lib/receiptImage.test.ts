import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shrinkReceipt } from './receiptImage'

type Outcome = 'load' | 'error' | 'never'

function stubImage(width: number, height: number, outcome: Outcome = 'load') {
  vi.stubGlobal(
    'Image',
    class {
      width = width
      height = height
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_url: string) {
        if (outcome === 'load') queueMicrotask(() => this.onload?.())
        if (outcome === 'error') queueMicrotask(() => this.onerror?.())
      }
    },
  )
}

const drawImage = vi.fn()

function stubEncode(blob: Blob | null) {
  return vi
    .spyOn(HTMLCanvasElement.prototype, 'toBlob')
    .mockImplementation((callback) => callback(blob))
}

const photo = (bytes: number, type = 'image/png') =>
  new File([new ArrayBuffer(bytes)], 'ticket.png', { type })

describe('shrinkReceipt', () => {
  beforeEach(() => {
    drawImage.mockClear()
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as never)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('scales a portrait receipt to 1600px wide, keeping its shape', async () => {
    stubImage(2400, 6000)
    const toBlob = stubEncode(new Blob(['small'], { type: 'image/jpeg' }))

    const result = await shrinkReceipt(photo(1000))

    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1600, 4000)
    expect(toBlob).toHaveBeenCalledWith(
      expect.any(Function),
      'image/jpeg',
      0.85,
    )
    expect(toBlob.mock.contexts[0]).toMatchObject({ width: 1600, height: 4000 })
    expect(result.type).toBe('image/jpeg')
    expect(result.name).toBe('receipt.jpg')
    expect(await result.text()).toBe('small')
    expect(HTMLCanvasElement.prototype.getContext).toHaveBeenCalledWith('2d')
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test')
  })

  it.each(['image/jpeg', 'image/png', 'image/webp'])(
    'sends a narrow %s as it is',
    async (type) => {
      stubImage(1600, 3200)
      const toBlob = stubEncode(new Blob(['small']))
      const file = photo(1000, type)

      expect(await shrinkReceipt(file)).toBe(file)
      expect(toBlob).not.toHaveBeenCalled()
    },
  )

  it('keeps a re-encode as big as the original, and drops a bigger one', async () => {
    stubImage(2000, 3000)
    stubEncode(new Blob([new ArrayBuffer(10)]))

    const same = photo(10)
    const smaller = photo(9)

    expect(await shrinkReceipt(same)).not.toBe(same)
    expect(await shrinkReceipt(smaller)).toBe(smaller)
  })

  it.each([
    ['is already narrow', 1600, 3200, 'load'],
    ['reports no size, as an SVG does', 0, 0, 'load'],
    ['reports no height', 2000, 0, 'load'],
    ['does not decode', 2000, 3000, 'error'],
  ] as const)('sends the original when it %s', async (_, w, h, outcome) => {
    stubImage(w, h, outcome)
    const toBlob = stubEncode(new Blob(['small']))
    const file = photo(1000)

    expect(await shrinkReceipt(file)).toBe(file)
    expect(toBlob).not.toHaveBeenCalled()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test')
  })

  it.each([
    ['narrow', 800, 1600, 800, 1600],
    ['wide', 2000, 3000, 1600, 2400],
  ])(
    'converts a %s HEIC even when the JPEG weighs more',
    async (_, w, h, outWidth, outHeight) => {
      stubImage(w, h)
      const toBlob = stubEncode(new Blob([new ArrayBuffer(20)]))

      const result = await shrinkReceipt(photo(10, 'image/heic'))

      expect(result.type).toBe('image/jpeg')
      expect(toBlob.mock.contexts[0]).toMatchObject({
        width: outWidth,
        height: outHeight,
      })
    },
  )

  it('sends the original HEIC when it does not decode', async () => {
    stubImage(2000, 3000, 'error')
    const heic = photo(10, 'image/heic')

    expect(await shrinkReceipt(heic)).toBe(heic)
  })

  it('sends the original when the canvas gives no context or no image', async () => {
    stubImage(2000, 3000)
    stubEncode(null)
    const file = photo(1000)
    expect(await shrinkReceipt(file)).toBe(file)

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    expect(await shrinkReceipt(file)).toBe(file)
  })

  it('gives up on a decode after 10 seconds', async () => {
    vi.useFakeTimers()
    stubImage(2000, 3000, 'never')
    const file = photo(1000)
    const settled = vi.fn()

    const result = shrinkReceipt(file).then((f) => {
      settled()
      return f
    })
    await vi.advanceTimersByTimeAsync(9_999)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)

    expect(await result).toBe(file)
  })

  it('never touches a PDF', async () => {
    const file = photo(1000, 'application/pdf')

    expect(await shrinkReceipt(file)).toBe(file)
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })
})
