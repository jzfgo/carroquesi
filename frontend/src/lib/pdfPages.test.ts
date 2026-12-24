import { describe, expect, it, vi, type Mock } from 'vitest'
import { countPdfPages } from './pdfPages'
import { getPdfjs } from './pdfjs'

vi.mock('./pdfjs', () => ({ getPdfjs: vi.fn() }))

const pdf = new File(['pdf-bytes'], 'ticket.pdf', { type: 'application/pdf' })

function stubPages(numPages: number) {
  const getDocument = vi.fn(() => ({
    promise: Promise.resolve({ numPages }),
    destroy: () => undefined,
  }))
  ;(getPdfjs as Mock).mockResolvedValueOnce({ getDocument })
  return getDocument
}

describe('countPdfPages', () => {
  it('counts the pages', async () => {
    const getDocument = stubPages(3)
    expect(await countPdfPages(pdf)).toBe(3)
    expect(getDocument).toHaveBeenCalledWith({ data: await pdf.arrayBuffer() })
  })

  it('gives no count for an empty document', async () => {
    stubPages(0)
    expect(await countPdfPages(pdf)).toBeNull()
  })

  it('gives no count when the PDF cannot be opened', async () => {
    ;(getPdfjs as Mock).mockRejectedValueOnce(new Error('chunk failed'))
    expect(await countPdfPages(pdf)).toBeNull()
  })
})
