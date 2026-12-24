const MAX_RECEIPT_WIDTH = 1600
const RESIZED_MIME_TYPE = 'image/jpeg'
const RESIZED_QUALITY = 0.85
const RESIZE_TIMEOUT_MS = 10_000
const STORABLE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

function resizeToJpeg(
  file: File,
  convertNarrow: boolean,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const done = (blob: Blob | null) => {
      clearTimeout(timer)
      URL.revokeObjectURL(url)
      resolve(blob)
    }
    const timer = setTimeout(() => done(null), RESIZE_TIMEOUT_MS)

    const img = new Image()
    img.onload = () => {
      const { width, height } = img
      if (!height || (width <= MAX_RECEIPT_WIDTH && !convertNarrow)) {
        done(null)
        return
      }
      const canvas = document.createElement('canvas')
      canvas.width = Math.min(width, MAX_RECEIPT_WIDTH)
      canvas.height = Math.round((height * canvas.width) / width)
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        done(null)
        return
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      canvas.toBlob(done, RESIZED_MIME_TYPE, RESIZED_QUALITY)
    }
    img.onerror = () => done(null)
    img.src = url
  })
}

export async function shrinkReceipt(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) return file
  const mustConvert = !STORABLE_IMAGE_TYPES.has(file.type)
  const resized = await resizeToJpeg(file, mustConvert)
  if (!resized || (resized.size > file.size && !mustConvert)) return file
  return new File([resized], 'receipt.jpg', { type: RESIZED_MIME_TYPE })
}
