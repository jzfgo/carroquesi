import { createReceiptUploadUrl } from './api'
import { getPdfjs } from './pdfjs'

const UPLOADABLE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
])

const MAX_RECEIPT_BYTES = 10 * 1024 * 1024

export function isStorable(file: File): boolean {
  return UPLOADABLE_TYPES.has(file.type)
}

export function storableReceipt(...candidates: File[]): File | null {
  return candidates.find(isStorable) ?? null
}

export async function uploadReceiptFile(
  getToken: () => Promise<string>,
  listId: string,
  scanId: string,
  file: File,
): Promise<void> {
  const pages =
    file.type === 'application/pdf' ? await countPdfPages(file) : undefined

  const { upload_url } = await createReceiptUploadUrl(
    getToken,
    listId,
    scanId,
    { content_type: file.type, pages },
  )

  const res = await fetch(upload_url, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type,
      'x-goog-content-length-range': `0,${MAX_RECEIPT_BYTES}`,
    },
    body: file,
  })
  if (!res.ok) {
    throw new Error(`Receipt upload failed: ${res.status}`)
  }
}

export async function countPdfPages(file: File): Promise<number | undefined> {
  try {
    const pdfjs = await getPdfjs()
    const task = pdfjs.getDocument({ data: await file.arrayBuffer() })
    const pages = (await task.promise).numPages
    void task.destroy()
    return pages > 0 ? pages : undefined
  } catch {
    return undefined
  }
}
