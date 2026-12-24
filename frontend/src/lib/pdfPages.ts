import { getPdfjs } from './pdfjs'

export async function countPdfPages(file: File): Promise<number | null> {
  try {
    const pdfjs = await getPdfjs()
    const task = pdfjs.getDocument({ data: await file.arrayBuffer() })
    const pages = (await task.promise).numPages
    void task.destroy()
    return pages > 0 ? pages : null
  } catch {
    return null
  }
}
